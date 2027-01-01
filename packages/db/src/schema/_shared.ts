import { sql, type SQLWrapper } from 'drizzle-orm';
import { check, integer, text } from 'drizzle-orm/sqlite-core';

/** Web Standards ID generator (bun:sqlite lokal maupun Cloudflare D1). */
export const createId = (): string => crypto.randomUUID();

/** Semua kolom waktu memakai integer epoch milidetik, konsisten lintas domain. */
export const timestampMs = (name: string) => integer(name, { mode: 'timestamp_ms' });

export const createdAtColumn = () =>
  timestampMs('created_at').notNull().$defaultFn(() => new Date());

export const updatedAtColumn = () =>
  timestampMs('updated_at')
    .notNull()
    .$defaultFn(() => new Date())
    .$onUpdateFn(() => new Date());

export const booleanColumn = (name: string, defaultValue = false) =>
  integer(name, { mode: 'boolean' }).notNull().default(defaultValue);

/** Kolom Json Prisma → teks JSON; tipe TS dinyatakan di sisi domain. */
export const jsonColumn = <T = unknown>(name: string) =>
  text(name, { mode: 'json' }).$type<T>();

/** CHECK constraint menggantikan enum native SQLite yang tidak ada. */
export function enumCheck(
  name: string,
  column: SQLWrapper,
  values: readonly string[],
  nullable = false,
) {
  // Nilai berasal dari konstanta enum statis; literal disisipkan langsung karena
  // SQLite DDL melarang bind parameter (`?`) di dalam CHECK constraint.
  const allowed = sql.raw(values.map((value) => `'${value.replace(/'/g, "''")}'`).join(', '));
  return check(
    name,
    nullable
      ? sql`${column} is null or ${column} in (${allowed})`
      : sql`${column} in (${allowed})`,
  );
}
