import { createHmac } from 'node:crypto';
import { and, eq, isNull } from 'drizzle-orm';
import type { LocalDbClient } from '@penglaris/db';
import { integrationsToWebhooks, webhooks } from '@penglaris/db';
import { safeFetch, webhookTimeoutMs, type ResolveImpl, type SafeFetchErrorCode } from '../lib/safe-fetch';

/**
 * Webhook delivery — port dari libraries/nestjs-libraries/src/database/prisma/
 * webhooks/webhooks.service.ts:51-75 + safe.fetch.ts:86-94 + controller test-ping.
 *
 * S7 (kontrak final 4q, plan/security_0001_safefetch-rereview.md):
 * - produksi HANYA memanggil `safeFetch` TANPA `fetchImpl` (pinning undici aktif);
 *   `deps.fetchImpl` / `deps.resolveImpl` hanya untuk test dan TIDAK diekspos route.
 * - `timeoutMs` eksplisit `webhookTimeoutMs()` (10s), `maxBytes` eksplisit 1 MiB
 *   (≤ 10 MiB; ≈2 MiB memori nyata per delivery bersamaan).
 * - `allowLoopbackHttp` TIDAK PERNAH diset untuk URL tenant; `ipFamily` tidak diset.
 * - body string; respons 3xx yang dikembalikan safeFetch = GAGAL terkirim.
 * - Keputusan port P2-R8: port bebas (paritas legacy), tidak ada filter port.
 */

/** Respons webhook hanya status; 1 MiB jauh di bawah cap 10 MiB (S7). */
export const WEBHOOK_MAX_RESPONSE_BYTES = 1024 * 1024;
export const WEBHOOK_USER_AGENT = 'Penglaris-Webhooks/1.0';

export interface WebhookDispatchDeps {
  /** TEST-ONLY: resolver flip untuk menguji pinning; produksi tidak mengisi. */
  resolveImpl?: ResolveImpl;
  /** TEST-ONLY: fetch tiruan; produksi TIDAK mengisi (S7). */
  fetchImpl?: typeof fetch;
  /** TEST-ONLY: override env (timeout/signing) dalam test. */
  env?: NodeJS.ProcessEnv;
}

export interface DispatchResult {
  outcome: 'delivered' | 'failed';
  status: number;
  /** Hanya SafeFetchError.code — tidak pernah err.message/cause mentah. */
  code?: SafeFetchErrorCode;
}

/** Legacy safe.fetch.ts:86-94 — HMAC-SHA256 deployment-wide, `sha256=<hex>`. */
export function webhookSignature(
  rawBody: string,
  env: NodeJS.ProcessEnv = process.env,
  fallbackJwtSecret = '',
): string {
  const secret = env.WEBHOOK_SIGNING_SECRET || env.JWT_SECRET || fallbackJwtSecret || '';
  return 'sha256=' + createHmac('sha256', secret).update(rawBody).digest('hex');
}

export interface EventContext {
  /** Wajib untuk event post/comment: integrasi org yang menjadi sumber event. */
  integrationId?: string;
}

export class WebhookDispatchService {
  constructor(
    private readonly db: LocalDbClient,
    /** JWT_SECRET aplikasi (dari config), dipakai bila WEBHOOK_SIGNING_SECRET unset. */
    private readonly jwtSecret: string = process.env.JWT_SECRET ?? '',
  ) {}

  private linkedIntegrationIds(orgId: string, webhookId: string): string[] {
    return this.db
      .select({ id: integrationsToWebhooks.integrationId })
      .from(integrationsToWebhooks)
      .innerJoin(
        // join ke webhooks untuk memastikan skop org pada relasi
        webhooks,
        eq(integrationsToWebhooks.webhookId, webhooks.id),
      )
      .where(and(eq(integrationsToWebhooks.webhookId, webhookId), eq(webhooks.organizationId, orgId)))
      .all()
      .map((r) => r.id);
  }

  /** Satu pengiriman ke satu webhook; tidak pernah melempar ke pemanggil. */
  async sendOne(
    webhook: typeof webhooks.$inferSelect,
    rawBody: string,
    env: NodeJS.ProcessEnv,
    deps?: WebhookDispatchDeps,
  ): Promise<DispatchResult> {
    const headers = {
      'Content-Type': 'application/json',
      'User-Agent': WEBHOOK_USER_AGENT,
      'X-Penglaris-Signature': webhookSignature(rawBody, env, this.jwtSecret),
    };
    try {
      // S7: tidak ada allowLoopbackHttp, ipFamily, maupun fetchImpl di produksi.
      const safeDeps: Parameters<typeof safeFetch>[2] = {
        ...(deps?.resolveImpl ? { resolveImpl: deps.resolveImpl } : {}),
        ...(deps?.fetchImpl ? { fetchImpl: deps.fetchImpl } : {}),
        env,
      };
      const response = await safeFetch(webhook.url, {
        method: 'POST',
        headers,
        body: rawBody,
        timeoutMs: webhookTimeoutMs(env),
        maxBytes: WEBHOOK_MAX_RESPONSE_BYTES,
      }, safeDeps);
      // 3xx tidak diikuti (S2) dan bukan sukses delivery (S7).
      if (response.status >= 300 && response.status < 400) {
        return { outcome: 'failed', status: response.status };
      }
      return { outcome: response.ok ? 'delivered' : 'failed', status: response.status };
    } catch (err) {
      const code = err && typeof err === 'object' && 'code' in err
        ? (err as { code: SafeFetchErrorCode }).code
        : undefined;
      return { outcome: 'failed', status: 0, ...(code ? { code } : {}) };
    }
  }

  /**
   * Kirim event ke seluruh webhook aktif org yang berlangganan.
   * Aturan kecocokan integrasi (lebih ketat dari legacy webhooks.service.ts:55-58
   * yang hanya mengecek `integrations.length === 0 || eventType === 'post.published'`):
   * bila webhook terikat integrasi, event hanya dikirim bila `data.integrationId`
   * (post → post.integrationId; comment → integrationId post induknya) ada di
   * himpunan itu. Webhook tanpa integrasi menerima semua event yang disubscribe.
   * Kegagalan satu webhook tidak menghentikan webhook lain dan tidak melempar.
   */
  async dispatchEvent(
    orgId: string,
    event: string,
    data: Record<string, unknown> & EventContext,
    deps?: WebhookDispatchDeps,
  ): Promise<DispatchResult[]> {
    const env = deps?.env ?? process.env;
    const rows = this.db
      .select()
      .from(webhooks)
      .where(and(eq(webhooks.organizationId, orgId), isNull(webhooks.deletedAt)))
      .all();

    const payload = JSON.stringify({ event, ...data });
    const results: DispatchResult[] = [];
    for (const row of rows) {
      // Legacy: events kosong (webhook pra-subscription) menerima semua event.
      if (row.events.length > 0 && !row.events.includes(event)) continue;
      const linked = this.linkedIntegrationIds(orgId, row.id);
      if (linked.length > 0 && (!data.integrationId || !linked.includes(data.integrationId))) {
        continue;
      }
      const result = await this.sendOne(row, payload, env, deps);
      // Log server ringkas tanpa URL, secret, atau payload.
      console.info(`[webhook-dispatch] event=${event} status=${result.status}`);
      results.push(result);
    }
    return results;
  }

  /** Test-ping legacy: satu event uji ke webhook tertentu saja (tanpa filter event/integrasi). */
  async testPing(orgId: string, id: string, deps?: WebhookDispatchDeps) {
    const row = this.db
      .select()
      .from(webhooks)
      .where(
        and(eq(webhooks.id, id), eq(webhooks.organizationId, orgId), isNull(webhooks.deletedAt)),
      )
      .get();
    if (!row) return null;

    const payload = JSON.stringify({
      event: 'ping',
      timestamp: new Date().toISOString(),
      data: { message: 'This is a test ping from Penglaris AI' },
    });
    const result = await this.sendOne(row, payload, deps?.env ?? process.env, deps);
    console.info(`[webhook-dispatch] event=ping status=${result.status}`);
    if (result.outcome === 'delivered') return { success: true, status: result.status };
    return {
      success: false,
      status: result.status,
      ...(result.code ? { code: result.code } : {}),
    };
  }
}
