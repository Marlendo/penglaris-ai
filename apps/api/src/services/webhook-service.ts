import { and, desc, eq, isNull } from 'drizzle-orm';
import { AppError } from '@penglaris/domain';
import type { LocalDbClient } from '@penglaris/db';
import { integrations, integrationsToWebhooks, webhooks } from '@penglaris/db';
import { assertSafePublicHttpsUrl } from '../lib/webhook-url';

/** Port dari libraries/nestjs-libraries/src/dtos/webhooks/webhooks.events.ts:6-13. */
export const SUPPORTED_WEBHOOK_EVENTS = [
  'post.published',
  'post.failed',
  'comment.new',
  'comment.reply',
  'analytics.snapshot_complete',
  'analytics.anomaly_detected',
] as const;
export type WebhookEvent = (typeof SUPPORTED_WEBHOOK_EVENTS)[number];

export interface IntegrationRef {
  id: string;
}

export interface WebhookInput {
  name: string;
  url: string;
  events: WebhookEvent[];
  integrations?: IntegrationRef[];
}

export interface WebhookPatch {
  name?: string;
  url?: string;
  events?: WebhookEvent[];
  integrations?: IntegrationRef[];
}

type WebhookRow = typeof webhooks.$inferSelect;

function assertEvents(events: WebhookEvent[]): void {
  if (!Array.isArray(events) || events.length === 0 || events.length > SUPPORTED_WEBHOOK_EVENTS.length) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Pilih minimal satu event webhook yang didukung.');
  }
  for (const event of events) {
    if (!(SUPPORTED_WEBHOOK_EVENTS as readonly string[]).includes(event)) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Event webhook tidak didukung.');
    }
  }
}

/** Whitelist: tanpa organizationId; secret tidak ada di schema (signing deployment-wide). */
function toWebhook(row: WebhookRow, linked: Array<{ id: string; name: string; picture: string | null }>) {
  return {
    id: row.id,
    name: row.name,
    url: row.url,
    events: row.events,
    integrations: linked,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export class WebhookService {
  constructor(private readonly db: LocalDbClient) {}

  private scoped(orgId: string, id: string): WebhookRow {
    const row = this.db
      .select()
      .from(webhooks)
      .where(
        and(eq(webhooks.id, id), eq(webhooks.organizationId, orgId), isNull(webhooks.deletedAt)),
      )
      .get();
    if (!row) throw new AppError(404, 'NOT_FOUND', 'Webhook tidak ditemukan.');
    return row;
  }

  private assertIntegrations(orgId: string, refs: IntegrationRef[]): void {
    for (const ref of refs) {
      const row = this.db
        .select({ id: integrations.id })
        .from(integrations)
        .where(
          and(
            eq(integrations.id, ref.id),
            eq(integrations.organizationId, orgId),
            isNull(integrations.deletedAt),
          ),
        )
        .get();
      if (!row) throw new AppError(404, 'NOT_FOUND', 'Integrasi tidak ditemukan.');
    }
  }

  private linkedIntegrations(orgId: string, webhookId: string) {
    return this.db
      .select({
        id: integrations.id,
        name: integrations.name,
        picture: integrations.picture,
      })
      .from(integrationsToWebhooks)
      .innerJoin(integrations, eq(integrationsToWebhooks.integrationId, integrations.id))
      .where(
        and(
          eq(integrationsToWebhooks.webhookId, webhookId),
          eq(integrations.organizationId, orgId),
        ),
      )
      .all();
  }

  private replaceLinks(webhookId: string, refs: IntegrationRef[]): void {
    this.db.delete(integrationsToWebhooks).where(eq(integrationsToWebhooks.webhookId, webhookId)).run();
    for (const ref of refs) {
      this.db
        .insert(integrationsToWebhooks)
        .values({ integrationId: ref.id, webhookId })
        .run();
    }
  }

  list(orgId: string) {
    const rows = this.db
      .select()
      .from(webhooks)
      .where(and(eq(webhooks.organizationId, orgId), isNull(webhooks.deletedAt)))
      .orderBy(desc(webhooks.createdAt))
      .all();
    return rows.map((row) => toWebhook(row, this.linkedIntegrations(orgId, row.id)));
  }

  get(orgId: string, id: string) {
    const row = this.scoped(orgId, id);
    return toWebhook(row, this.linkedIntegrations(orgId, row.id));
  }

  create(orgId: string, input: WebhookInput) {
    assertSafePublicHttpsUrl(input.url, 'URL webhook');
    assertEvents(input.events);
    const refs = input.integrations ?? [];
    this.assertIntegrations(orgId, refs);
    const created = this.db
      .insert(webhooks)
      .values({
        id: crypto.randomUUID(),
        organizationId: orgId,
        name: input.name,
        url: input.url,
        events: input.events,
      })
      .returning()
      .get();
    this.replaceLinks(created.id, refs);
    return toWebhook(created, this.linkedIntegrations(orgId, created.id));
  }

  update(orgId: string, id: string, input: WebhookPatch) {
    const existing = this.scoped(orgId, id);
    if (input.url !== undefined) assertSafePublicHttpsUrl(input.url, 'URL webhook');
    if (input.events !== undefined) assertEvents(input.events);
    if (input.integrations !== undefined) this.assertIntegrations(orgId, input.integrations);

    const update: Partial<typeof webhooks.$inferInsert> = { updatedAt: new Date() };
    if (input.name !== undefined) update.name = input.name;
    if (input.url !== undefined) update.url = input.url;
    if (input.events !== undefined) update.events = input.events;
    if (Object.keys(update).length > 1) {
      this.db.update(webhooks).set(update).where(eq(webhooks.id, existing.id)).run();
    }
    if (input.integrations !== undefined) this.replaceLinks(existing.id, input.integrations);
    return toWebhook(this.scoped(orgId, id), this.linkedIntegrations(orgId, id));
  }

  softDelete(orgId: string, id: string): { success: true } {
    const existing = this.scoped(orgId, id);
    this.db
      .update(webhooks)
      .set({ deletedAt: new Date(), updatedAt: new Date() })
      .where(eq(webhooks.id, existing.id))
      .run();
    return { success: true };
  }
}
