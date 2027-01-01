import { and, asc, eq, isNull, lte } from 'drizzle-orm';
import type { LocalDbClient } from '@penglaris/db';
import { inngestFunctionRuns, integrations, posts } from '@penglaris/db';
import { getJobBatchSize, getJobIntervalMs, isJobsEnabled } from '../lib/job-config';
import { randomToken } from '../lib/crypto';
import { ChannelCredentialsService } from './channel-credentials-service';
import { NotificationService } from './notification-service';
import { PublisherUnavailableError, UnconfiguredPostPublisher, type PostPublisher } from './post-publisher';
import { WebhookDispatchService } from './webhook-dispatch-service';

export interface JobRunnerOptions {
  db: LocalDbClient;
  notificationService?: NotificationService;
  credentialsService?: ChannelCredentialsService;
  webhookDispatcher?: WebhookDispatchService;
  publisher?: PostPublisher;
  enabled?: boolean;
  intervalMs?: number;
  batchSize?: number;
}

export type ProcessOutcome = 'published' | 'failed' | 'skipped';

const LEDGER_PREFIX = 'post-publish-local:';
const UNAVAILABLE_MESSAGE = 'Publikasi gagal: klien provider channel belum tersedia.';
const GENERIC_FAILURE_MESSAGE = 'Publikasi gagal. Periksa kembali channel dan coba lagi.';

export class JobRunner {
  private readonly db: LocalDbClient;
  private readonly notifications: NotificationService;
  private readonly credentials: ChannelCredentialsService;
  private readonly webhooks: WebhookDispatchService;
  private readonly publisher: PostPublisher;
  private readonly enabled: boolean;
  private readonly intervalMs: number;
  private readonly batchSize: number;
  private timer: ReturnType<typeof setInterval> | null = null;
  private processing = false;

  constructor(options: JobRunnerOptions) {
    this.db = options.db;
    this.notifications = options.notificationService ?? new NotificationService(options.db);
    this.credentials = options.credentialsService ?? new ChannelCredentialsService(options.db);
    this.webhooks = options.webhookDispatcher ?? new WebhookDispatchService(options.db);
    // TIDAK ADA fallback publisher produksi: default selalu gagal jujur.
    this.publisher = options.publisher ?? new UnconfiguredPostPublisher();
    this.enabled = options.enabled ?? isJobsEnabled();
    this.intervalMs = options.intervalMs ?? getJobIntervalMs();
    this.batchSize = options.batchSize ?? getJobBatchSize();
  }

  /**
   * Claim atomik QUEUE → PUBLISHING (posts.repository.ts:610-620).
   * Guard `state = 'QUEUE'` di UPDATE membuat pemanggilan kedua untuk post
   * yang sama mengembalikan false — tidak ada dobel publikasi dalam proses.
   */
  claimDuePost(postId: string, orgId: string): boolean {
    const claimed = this.db
      .update(posts)
      .set({ state: 'PUBLISHING', updatedAt: new Date() })
      .where(
        and(
          eq(posts.id, postId),
          eq(posts.organizationId, orgId),
          eq(posts.state, 'QUEUE'),
          isNull(posts.deletedAt),
        ),
      )
      .returning({ id: posts.id })
      .all();
    return claimed.length === 1;
  }

  private ledgerStart(functionId: string): number {
    const startedAt = new Date();
    this.db
      .insert(inngestFunctionRuns)
      .values({
        id: randomToken(16),
        functionId,
        startedAt,
        status: 'running',
      })
      .onConflictDoUpdate({
        target: inngestFunctionRuns.functionId,
        set: { status: 'running', startedAt, completedAt: null, durationMs: null, error: null, updatedAt: startedAt },
      })
      .run();
    return startedAt.getTime();
  }

  private ledgerFinish(functionId: string, startedMs: number, status: 'completed' | 'failed', error?: string): void {
    const completedAt = new Date();
    this.db
      .update(inngestFunctionRuns)
      .set({
        status,
        completedAt,
        durationMs: completedAt.getTime() - startedMs,
        ...(error ? { error } : {}),
        updatedAt: completedAt,
      })
      .where(eq(inngestFunctionRuns.functionId, functionId))
      .run();
  }

  async processClaimed(post: typeof posts.$inferSelect): Promise<'published' | 'failed'> {
    const functionId = `${LEDGER_PREFIX}${post.id}`;
    const startedMs = this.ledgerStart(functionId);
    const integration = this.db
      .select()
      .from(integrations)
      .where(
        and(
          eq(integrations.id, post.integrationId),
          eq(integrations.organizationId, post.organizationId),
          isNull(integrations.deletedAt),
        ),
      )
      .get();

    const integrationName = integration?.name ?? post.integrationId;
    try {
      if (!integration) {
        throw new PublisherUnavailableError('Channel tidak ditemukan untuk organisasi ini.');
      }
      const credentials = await this.credentials.resolveChannelCredentials(post.organizationId, integration.id);
      const result = await this.publisher.publish(post, integration, credentials);
      // P1-5: bukti eksternal wajib ada SEBELUM UPDATE apa pun. Tanpa bukti
      // jatuh ke jalur ERROR yang sama (bukan PUBLISHED tanpa releaseURL).
      const releaseURL = result.releaseURL;
      const externalId = result.externalId;
      let validHttps = false;
      if (releaseURL) {
        try {
          validHttps = new URL(releaseURL).protocol === 'https:';
        } catch {
          validHttps = false;
        }
      }
      if (!validHttps || !releaseURL || !externalId) {
        throw new PublisherUnavailableError('Bukti publikasi tidak lengkap dari provider.');
      }
      // Satu UPDATE atomik: state + releaseURL + releaseId + error=null.
      const now = new Date();
      const updated = this.db
        .update(posts)
        .set({
          state: 'PUBLISHED',
          releaseURL,
          releaseId: externalId,
          error: null,
          updatedAt: now,
        })
        .where(
          and(
            eq(posts.id, post.id),
            eq(posts.organizationId, post.organizationId),
            eq(posts.state, 'PUBLISHING'),
          ),
        )
        .returning({ id: posts.id })
        .all();
      if (updated.length === 0) {
        throw new Error('Claim state berubah sebelum publikasi selesai');
      }
      await this.notifications.notify({
        orgId: post.organizationId,
        category: 'post_published',
        title: `Postingan berhasil dipublikasikan di ${integrationName}`,
        message: `Postingan ${post.id} telah dipublikasikan pada ${integrationName}.`,
        ...(result.releaseURL ? { link: result.releaseURL } : {}),
        metadata: { postId: post.id, integrationName, releaseURL: result.releaseURL },
        channels: { email: true, push: false, inApp: true },
      });
      this.ledgerFinish(functionId, startedMs, 'completed');
      // Best-effort: kegagalan webhook tidak mengubah hasil publish (legacy post.activity.ts:628-637).
      try {
        await this.webhooks.dispatchEvent(post.organizationId, 'post.published', {
          postId: post.id,
          integrationId: post.integrationId,
          integrationName,
          ...(result.releaseURL ? { releaseURL: result.releaseURL } : {}),
        });
      } catch {
        // delivery tidak pernah menggagalkan publish
      }
      return 'published';
    } catch (err) {
      // Detail teknis hanya di log server (tanpa kredensial/secret/PII).
      console.error(`[job-runner] publish failed post=${post.id} error=${err instanceof Error ? err.name : 'Error'}`);
      const userMessage =
        err instanceof PublisherUnavailableError ? UNAVAILABLE_MESSAGE : GENERIC_FAILURE_MESSAGE;
      const now = new Date();
      this.db
        .update(posts)
        .set({ state: 'ERROR', error: userMessage, updatedAt: now })
        .where(
          and(
            eq(posts.id, post.id),
            eq(posts.organizationId, post.organizationId),
            eq(posts.state, 'PUBLISHING'),
          ),
        )
        .run();
      await this.notifications.notify({
        orgId: post.organizationId,
        category: 'post_failed',
        title: `Gagal mempublikasikan postingan di ${integrationName}`,
        message: `Postingan ${post.id} tidak berhasil dipublikasikan. ${userMessage}`,
        metadata: { postId: post.id, integrationName, errMessage: userMessage },
        channels: { email: true, push: true, inApp: true },
      });
      this.ledgerFinish(functionId, startedMs, 'failed', userMessage);
      try {
        await this.webhooks.dispatchEvent(post.organizationId, 'post.failed', {
          postId: post.id,
          integrationId: post.integrationId,
          integrationName,
          error: userMessage,
        });
      } catch {
        // delivery tidak pernah menggagalkan penandaan error
      }
      return 'failed';
    }
  }

  /** Satu tick: ambil batch DUE oldest-first, claim satu per satu, proses berurutan. */
  async tick(): Promise<{ processed: number; published: number; failed: number }> {
    if (!this.enabled || this.processing) {
      return { processed: 0, published: 0, failed: 0 };
    }
    this.processing = true;
    try {
      const due = this.db
        .select()
        .from(posts)
        .where(
          and(
            eq(posts.state, 'QUEUE'),
            lte(posts.publishDate, new Date()),
            isNull(posts.deletedAt),
            isNull(posts.parentPostId),
          ),
        )
        .orderBy(asc(posts.publishDate), asc(posts.createdAt))
        .limit(this.batchSize)
        .all();

      let published = 0;
      let failed = 0;
      for (const post of due) {
        if (!this.claimDuePost(post.id, post.organizationId)) continue;
        const outcome = await this.processClaimed(post);
        if (outcome === 'published') published += 1;
        else failed += 1;
      }
      return { processed: published + failed, published, failed };
    } finally {
      this.processing = false;
    }
  }

  start(): void {
    if (!this.enabled || this.timer) return;
    this.timer = setInterval(() => {
      this.tick().catch((err) => {
        console.error(`[job-runner] tick error=${err instanceof Error ? err.name : 'Error'}`);
      });
    }, this.intervalMs);
    this.timer.unref?.();
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }
}
