import { and, asc, desc, eq, gte, like, lte } from 'drizzle-orm';
import { createHash } from 'node:crypto';
import { AppError } from '@penglaris/domain';
import type { LocalDbClient } from '@penglaris/db';
import { orgShortLinkConfigs, posts, shortLinkSnapshots, shortLinks } from '@penglaris/db';
import { decryptSecret, encryptSecret, isEncrypted } from '../lib/encryption';
import { randomToken } from '../lib/crypto';

const DAY_MS = 86_400_000;
const CODE_PATTERN = /^[a-f0-9]{12}$/;
const NOT_FOUND_LINK = 'Tautan pendek tidak ditemukan.';
const NOT_FOUND_CONFIG = 'Konfigurasi shortlink tidak ditemukan.';

type ConfigRow = typeof orgShortLinkConfigs.$inferSelect;
type LinkRow = typeof shortLinks.$inferSelect;

export interface ConfigInput {
  credentials?: Record<string, string>;
  extraConfig?: Record<string, string>;
  customDomain?: string;
  name?: string;
  version?: string;
  enabled?: boolean;
  isActive?: boolean;
}

function canonical(credentials?: Record<string, string>, customDomain?: string): string {
  if (!credentials || Object.keys(credentials).length === 0) return '';
  return Object.keys(credentials)
    .sort()
    .map((key) => `${key}=${credentials[key]}`)
    .join('&') + `|${customDomain ?? ''}`;
}

function fingerprint(identifier: string, version: string, credentials?: Record<string, string>, customDomain?: string): string | null {
  const raw = canonical(credentials, customDomain);
  if (!raw) return null;
  return createHash('sha256').update(`${identifier}|${version}|${raw}`).digest('hex').slice(0, 32);
}

function safeUrl(raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new AppError(400, 'VALIDATION_ERROR', 'URL tujuan tidak valid.');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new AppError(400, 'VALIDATION_ERROR', 'Hanya URL http atau https yang diizinkan.');
  }
  if (url.username || url.password) {
    throw new AppError(400, 'VALIDATION_ERROR', 'URL tujuan tidak boleh memuat kredensial.');
  }
  if (raw.length > 2048) {
    throw new AppError(400, 'VALIDATION_ERROR', 'URL tujuan terlalu panjang.');
  }
  return url;
}

/** Metadata saja: `credentials` dan `extraConfig` tidak pernah dikembalikan ke HTTP. */
function toConfig(row: ConfigRow) {
  return {
    id: row.id,
    identifier: row.identifier,
    version: row.version,
    name: row.name,
    enabled: row.enabled ?? false,
    isActive: row.isActive ?? false,
    customDomain: row.customDomain,
    accountFingerprint: row.accountFingerprint,
    hasCredentials: Boolean(row.credentials),
    hasExtraConfig: Boolean(row.extraConfig),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function toLink(row: LinkRow) {
  return {
    id: row.id,
    provider: row.provider,
    providerVersion: row.providerVersion,
    shortUrl: row.shortUrl,
    originalUrl: row.originalUrl,
    providerLinkId: row.providerLinkId,
    postId: row.postId,
    createdAt: row.createdAt.toISOString(),
    // Jujur: provider eksternal belum didaftarkan phase ini.
    providerRegistered: Boolean(row.providerLinkId),
  };
}

export class ShortLinkService {
  constructor(
    private readonly db: LocalDbClient,
    private readonly encryptionKey?: string,
  ) {}

  private scopedConfig(orgId: string, id: string): ConfigRow {
    const row = this.db
      .select()
      .from(orgShortLinkConfigs)
      .where(and(eq(orgShortLinkConfigs.id, id), eq(orgShortLinkConfigs.organizationId, orgId)))
      .get();
    if (!row) throw new AppError(404, 'NOT_FOUND', NOT_FOUND_CONFIG);
    return row;
  }

  private scopedLink(orgId: string, id: string): LinkRow {
    const row = this.db
      .select()
      .from(shortLinks)
      .where(and(eq(shortLinks.id, id), eq(shortLinks.organizationId, orgId)))
      .get();
    if (!row) throw new AppError(404, 'NOT_FOUND', NOT_FOUND_LINK);
    return row;
  }

  private activeConfig(orgId: string, identifier?: string): ConfigRow | undefined {
    const conditions = [
      eq(orgShortLinkConfigs.organizationId, orgId),
      eq(orgShortLinkConfigs.enabled, true),
      eq(orgShortLinkConfigs.isActive, true),
    ];
    if (identifier) conditions.push(eq(orgShortLinkConfigs.identifier, identifier));
    return this.db.select().from(orgShortLinkConfigs).where(and(...conditions)).get();
  }

  /** Resolusi kredensial server-side saja — TANPA env fallback (agents/providers/shortlink.md). */
  async resolveCredentials(orgId: string, identifier: string): Promise<Record<string, string>> {
    const config = this.activeConfig(orgId, identifier) ??
      this.db
        .select()
        .from(orgShortLinkConfigs)
        .where(and(eq(orgShortLinkConfigs.organizationId, orgId), eq(orgShortLinkConfigs.identifier, identifier)))
        .get();
    if (!config?.credentials) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Kredensial provider shortlink belum dikonfigurasi untuk organisasi ini.');
    }
    if (!isEncrypted(config.credentials)) {
      throw new AppError(500, 'INTERNAL_ERROR', 'Format kredensial tidak dikenali.');
    }
    try {
      const parsed = JSON.parse(await decryptSecret(config.credentials, this.encryptionKey));
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('invalid');
      return parsed as Record<string, string>;
    } catch {
      throw new AppError(500, 'INTERNAL_ERROR', 'Kredensial tidak dapat dibaca.');
    }
  }

  // ── Config CRUD ──────────────────────────────────────────────

  listConfigs(orgId: string) {
    const rows = this.db
      .select()
      .from(orgShortLinkConfigs)
      .where(eq(orgShortLinkConfigs.organizationId, orgId))
      .orderBy(asc(orgShortLinkConfigs.createdAt))
      .all();
    return {
      active: rows.find((r) => r.isActive && r.enabled) ? toConfig(rows.find((r) => r.isActive && r.enabled)!) : null,
      configs: rows.map(toConfig),
    };
  }

  async upsertConfig(orgId: string, identifier: string, input: ConfigInput) {
    const version = input.version ?? 'v1';
    const fp = fingerprint(identifier, version, input.credentials, input.customDomain);
    const encryptedCredentials =
      input.credentials && Object.keys(input.credentials).length > 0
        ? await encryptSecret(JSON.stringify(input.credentials), this.encryptionKey)
        : undefined;
    const encryptedExtra =
      input.extraConfig && Object.keys(input.extraConfig).length > 0
        ? await encryptSecret(JSON.stringify(input.extraConfig), this.encryptionKey)
        : undefined;
    const existing = this.db
      .select()
      .from(orgShortLinkConfigs)
      .where(
        and(
          eq(orgShortLinkConfigs.organizationId, orgId),
          eq(orgShortLinkConfigs.identifier, identifier),
        ),
      )
      .all();
    // Satu baris per (org, identifier), mengikuti update-in-place di
    // org-shortlink-settings.service.ts:100-124.
    const target = existing[0];
    if (target) {
      this.db
        .update(orgShortLinkConfigs)
        .set({
          version,
          enabled: input.enabled ?? true,
          ...(encryptedCredentials !== undefined ? { credentials: encryptedCredentials } : {}),
          ...(encryptedExtra !== undefined ? { extraConfig: encryptedExtra } : {}),
          ...(input.customDomain !== undefined ? { customDomain: input.customDomain } : {}),
          ...(input.name !== undefined ? { name: input.name } : {}),
          ...(fp !== null ? { accountFingerprint: fp } : {}),
          updatedAt: new Date(),
        })
        .where(eq(orgShortLinkConfigs.id, target.id))
        .run();
      if (input.isActive === true) this.setActive(orgId, identifier, target.id);
      return toConfig(this.scopedConfig(orgId, target.id));
    }

    const activate = input.isActive ?? existing.length === 0;
    if (activate) this.clearActive(orgId);
    const created = this.db
      .insert(orgShortLinkConfigs)
      .values({
        id: randomToken(16),
        organizationId: orgId,
        identifier,
        version,
        enabled: input.enabled ?? true,
        isActive: activate,
        credentials: encryptedCredentials ?? null,
        extraConfig: encryptedExtra ?? null,
        customDomain: input.customDomain ?? null,
        name: input.name ?? null,
        accountFingerprint: fp,
      })
      .returning()
      .get();
    return toConfig(created);
  }

  private clearActive(orgId: string): void {
    this.db
      .update(orgShortLinkConfigs)
      .set({ isActive: false, updatedAt: new Date() })
      .where(eq(orgShortLinkConfigs.organizationId, orgId))
      .run();
  }

  setActive(orgId: string, identifier: string, configId?: string): { identifier: string; isActive: true } {
    const matches = this.db
      .select()
      .from(orgShortLinkConfigs)
      .where(and(eq(orgShortLinkConfigs.organizationId, orgId), eq(orgShortLinkConfigs.identifier, identifier)))
      .all();
    const target = configId ? matches.find((m) => m.id === configId) : matches[0];
    if (!target) throw new AppError(404, 'NOT_FOUND', NOT_FOUND_CONFIG);
    this.clearActive(orgId);
    this.db
      .update(orgShortLinkConfigs)
      .set({ isActive: true, enabled: true, updatedAt: new Date() })
      .where(eq(orgShortLinkConfigs.id, target.id))
      .run();
    return { identifier, isActive: true };
  }

  deleteConfig(orgId: string, identifier: string): { success: true } {
    const rows = this.db
      .select()
      .from(orgShortLinkConfigs)
      .where(and(eq(orgShortLinkConfigs.organizationId, orgId), eq(orgShortLinkConfigs.identifier, identifier)))
      .all();
    if (rows.length === 0) throw new AppError(404, 'NOT_FOUND', NOT_FOUND_CONFIG);
    for (const row of rows) {
      this.db.delete(orgShortLinkConfigs).where(eq(orgShortLinkConfigs.id, row.id)).run();
    }
    return { success: true };
  }

  // ── ShortLink CRUD (record lokal) ────────────────────────────

  async createLink(orgId: string, input: { originalUrl: string; postId?: string; provider?: string }, origin: string) {
    const target = safeUrl(input.originalUrl);
    const config = this.activeConfig(orgId, input.provider);
    if (!config) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Konfigurasi provider shortlink aktif belum tersedia.');
    }
    // Pastikan kredensial per-org dapat di-resolve server-side (tanpa env fallback).
    await this.resolveCredentials(orgId, config.identifier);
    if (input.postId) {
      const post = this.db
        .select({ id: posts.id })
        .from(posts)
        .where(and(eq(posts.id, input.postId), eq(posts.organizationId, orgId)))
        .get();
      if (!post) throw new AppError(404, 'NOT_FOUND', 'Postingan tidak ditemukan.');
    }

    let code: string;
    let shortUrl: string;
    do {
      code = randomToken(6);
      shortUrl = `${origin}/s/${code}`;
    } while (
      this.db.select({ id: shortLinks.id }).from(shortLinks).where(eq(shortLinks.shortUrl, shortUrl)).get()
    );

    const created = this.db
      .insert(shortLinks)
      .values({
        id: randomToken(16),
        organizationId: orgId,
        provider: config.identifier,
        providerVersion: config.version,
        shortUrl,
        originalUrl: target.toString(),
        providerLinkId: null,
        postId: input.postId ?? null,
      })
      .returning()
      .get();
    return toLink(created);
  }

  listLinks(orgId: string) {
    return this.db
      .select()
      .from(shortLinks)
      .where(eq(shortLinks.organizationId, orgId))
      .orderBy(desc(shortLinks.createdAt))
      .all()
      .map(toLink);
  }

  getLink(orgId: string, id: string) {
    return toLink(this.scopedLink(orgId, id));
  }

  getLinkByCode(orgId: string, code: string) {
    if (!CODE_PATTERN.test(code)) throw new AppError(404, 'NOT_FOUND', NOT_FOUND_LINK);
    const row = this.db
      .select()
      .from(shortLinks)
      .where(and(eq(shortLinks.organizationId, orgId), like(shortLinks.shortUrl, `%/s/${code}`)))
      .get();
    if (!row) throw new AppError(404, 'NOT_FOUND', NOT_FOUND_LINK);
    return toLink(row);
  }

  patchLink(orgId: string, id: string, input: { originalUrl?: string }) {
    this.scopedLink(orgId, id);
    const url = input.originalUrl ? safeUrl(input.originalUrl).toString() : undefined;
    this.db
      .update(shortLinks)
      .set(url ? { originalUrl: url } : {})
      .where(and(eq(shortLinks.id, id), eq(shortLinks.organizationId, orgId)))
      .run();
    return toLink(this.scopedLink(orgId, id));
  }

  deleteLink(orgId: string, id: string): { success: true } {
    this.scopedLink(orgId, id);
    this.db.delete(shortLinks).where(and(eq(shortLinks.id, id), eq(shortLinks.organizationId, orgId))).run();
    return { success: true };
  }

  // ── Redirect publik + snapshot klik ─────────────────────────

  resolveForRedirect(code: string): { orgId: string; linkId: string; originalUrl: string } {
    if (!CODE_PATTERN.test(code)) throw new AppError(404, 'NOT_FOUND', NOT_FOUND_LINK);
    const row = this.db
      .select()
      .from(shortLinks)
      .where(like(shortLinks.shortUrl, `%/s/${code}`))
      .get();
    if (!row) throw new AppError(404, 'NOT_FOUND', NOT_FOUND_LINK);
    // Link dianggap tidak aktif bila provider config org-nya dinonaktifkan/non-aktif.
    if (!this.activeConfig(row.organizationId, row.provider)) {
      throw new AppError(404, 'NOT_FOUND', NOT_FOUND_LINK);
    }
    return {
      orgId: row.organizationId,
      linkId: row.id,
      originalUrl: safeUrl(row.originalUrl).toString(),
    };
  }

  /** Catat klik harian (UTC) ke short_link_snapshots; tanpa IP/UA/PII. */
  recordClick(orgId: string, linkId: string): void {
    const day = Math.floor(Date.now() / DAY_MS) * DAY_MS;
    const existing = this.db
      .select()
      .from(shortLinkSnapshots)
      .where(and(eq(shortLinkSnapshots.shortLinkId, linkId), eq(shortLinkSnapshots.date, new Date(day))))
      .get();
    if (existing) {
      this.db
        .update(shortLinkSnapshots)
        .set({ clicks: existing.clicks + 1 })
        .where(eq(shortLinkSnapshots.id, existing.id))
        .run();
    } else {
      this.db
        .insert(shortLinkSnapshots)
        .values({ id: randomToken(16), organizationId: orgId, shortLinkId: linkId, clicks: 1, date: new Date(day) })
        .run();
    }
  }

  snapshots(orgId: string, linkId: string, from?: string, to?: string) {
    this.scopedLink(orgId, linkId);
    const conditions = [
      eq(shortLinkSnapshots.organizationId, orgId),
      eq(shortLinkSnapshots.shortLinkId, linkId),
    ];
    if (from) conditions.push(gte(shortLinkSnapshots.date, new Date(`${from}T00:00:00.000Z`)));
    if (to) conditions.push(lte(shortLinkSnapshots.date, new Date(`${to}T23:59:59.999Z`)));
    const rows = this.db
      .select()
      .from(shortLinkSnapshots)
      .where(and(...conditions))
      .orderBy(asc(shortLinkSnapshots.date))
      .all();
    return {
      snapshots: rows.map((row) => ({
        date: row.date.toISOString().slice(0, 10),
        clicks: row.clicks,
      })),
      totalClicks: rows.reduce((sum, row) => sum + row.clicks, 0),
    };
  }
}
