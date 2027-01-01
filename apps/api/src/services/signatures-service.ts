import { and, desc, eq, isNull } from 'drizzle-orm';
import { AppError } from '@penglaris/domain';
import { files, signatures, type LocalDbClient } from '@penglaris/db';

type SignatureRow = typeof signatures.$inferSelect;

export interface SignatureInput {
  name?: string | null;
  content: string;
  autoAdd: boolean;
  channels?: string[];
  pictureId?: string | null;
}

/** Whitelist sesuai kontrak FE (`signatures.component.tsx:18-31`): tanpa organizationId. */
function shape(row: SignatureRow, picturePath: string | null) {
  return {
    id: row.id,
    name: row.name,
    content: row.content,
    autoAdd: row.autoAdd === true,
    channels: row.channels ?? [],
    usageCount: row.usageCount,
    picture: row.pictureId ? { id: row.pictureId, path: picturePath } : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

/**
 * Snippet tanda tangan konten per-org (phase 4z). Port
 * `signature.controller.ts:21-75`, `signature.service.ts:8-36`,
 * `signature.repository.ts:9-79` pada `signatures`
 * (`engagement.ts:126-147`: `organizationId` notNull, TANPA `userId`).
 *
 * `content` dikirim apa adanya sebagai data teks (BUKAN HTML yang dirender,
 * tanpa sanitasi yang mengubah data tersimpan). Tidak ada penyisipan signature
 * ke postingan; `trackUsage` hanya menaikkan `usageCount` lokal.
 */
export class SignaturesService {
  constructor(private readonly db: LocalDbClient) {}

  private picturePaths(orgId: string, rows: SignatureRow[]): Map<string, string> {
    const ids = Array.from(new Set(rows.map((r) => r.pictureId).filter((id): id is string => Boolean(id))));
    if (ids.length === 0) return new Map();
    const found = this.db
      .select({ id: files.id, path: files.path })
      .from(files)
      .where(and(eq(files.organizationId, orgId), isNull(files.deletedAt)))
      .all();
    const byId = new Map(found.map((f) => [f.id, f.path]));
    return new Map(ids.filter((id) => byId.has(id)).map((id) => [id, byId.get(id)!]));
  }

  private shapeMany(orgId: string, rows: SignatureRow[]) {
    const paths = this.picturePaths(orgId, rows);
    return rows.map((row) => shape(row, row.pictureId ? (paths.get(row.pictureId) ?? null) : null));
  }

  /** `GET /signatures` — `deletedAt IS NULL`, `createdAt DESC`. */
  list(orgId: string) {
    const rows = this.db
      .select()
      .from(signatures)
      .where(and(eq(signatures.organizationId, orgId), isNull(signatures.deletedAt)))
      .orderBy(desc(signatures.createdAt))
      .all();
    return this.shapeMany(orgId, rows);
  }

  /** `GET /signatures/default` — baris pertama `autoAdd: true`, atau `{}` bila kosong. */
  getDefault(orgId: string) {
    const row = this.db
      .select()
      .from(signatures)
      .where(
        and(
          eq(signatures.organizationId, orgId),
          eq(signatures.autoAdd, true),
          isNull(signatures.deletedAt),
        ),
      )
      .orderBy(desc(signatures.createdAt))
      .get();
    return row ? this.shapeMany(orgId, [row])[0] : {};
  }

  /** `GET /signatures/auto` — semua `autoAdd: true` dengan scope channel masing-masing. */
  listAuto(orgId: string) {
    const rows = this.db
      .select()
      .from(signatures)
      .where(
        and(
          eq(signatures.organizationId, orgId),
          eq(signatures.autoAdd, true),
          isNull(signatures.deletedAt),
        ),
      )
      .orderBy(desc(signatures.createdAt))
      .all();
    return this.shapeMany(orgId, rows);
  }

  private assertOwnedPicture(orgId: string, pictureId: string): void {
    const row = this.db
      .select({ id: files.id })
      .from(files)
      .where(and(eq(files.id, pictureId), eq(files.organizationId, orgId), isNull(files.deletedAt)))
      .get();
    if (!row) throw new AppError(400, 'VALIDATION_ERROR', 'File gambar tidak ditemukan di organisasi ini.');
  }

  private getActiveRow(orgId: string, id: string): SignatureRow | undefined {
    return this.db
      .select()
      .from(signatures)
      .where(and(eq(signatures.id, id), eq(signatures.organizationId, orgId), isNull(signatures.deletedAt)))
      .get();
  }

  /** `POST /signatures` & `PUT /signatures/:id` (`createOrUpdateSignature`). */
  save(orgId: string, body: SignatureInput, id?: string) {
    if (body.pictureId) this.assertOwnedPicture(orgId, body.pictureId);
    const values = {
      name: body.name ?? null,
      // Teks apa adanya: tidak ada sanitasi HTML / perubahan isi.
      content: body.content,
      autoAdd: body.autoAdd,
      channels: body.channels ?? [],
      pictureId: body.pictureId ?? null,
      updatedAt: new Date(),
    };
    if (id) {
      const existing = this.getActiveRow(orgId, id);
      if (!existing) throw new AppError(404, 'NOT_FOUND', 'Signature tidak ditemukan.');
      this.db.update(signatures).set(values).where(eq(signatures.id, existing.id)).run();
      return { id: existing.id };
    }
    const created = this.db
      .insert(signatures)
      .values({ organizationId: orgId, ...values })
      .returning({ id: signatures.id })
      .get();
    return { id: created.id };
  }

  /** `POST /signatures/:id/track-usage` — `UPDATE ... SET usageCount = usageCount + 1`. */
  trackUsage(orgId: string, id: string): boolean {
    const row = this.getActiveRow(orgId, id);
    if (!row) return false;
    this.db
      .update(signatures)
      .set({ usageCount: row.usageCount + 1, updatedAt: new Date() })
      .where(eq(signatures.id, row.id))
      .run();
    return true;
  }

  /** `DELETE /signatures/:id` — soft delete (`deletedAt`), mengembalikan whitelist baris. */
  delete(orgId: string, id: string) {
    const existing = this.getActiveRow(orgId, id);
    if (!existing) throw new AppError(404, 'NOT_FOUND', 'Signature tidak ditemukan.');
    const row = this.db
      .update(signatures)
      .set({ deletedAt: new Date(), updatedAt: new Date() })
      .where(eq(signatures.id, existing.id))
      .returning()
      .get();
    return shape(row, row.pictureId ? (this.picturePaths(orgId, [row]).get(row.pictureId) ?? null) : null);
  }
}
