# Database — Drizzle + SQLite lokal

Panduan perubahan skema dan data untuk `@penglaris/db`. Konteks sistem ada di
[`../../docs/ARCHITECTURE.md`](../../docs/ARCHITECTURE.md) dan aturan query tenant di
[`security.md`](./security.md).

## Lokasi & dialek

- Dialek **SQLite** dipilih agar satu definisi skema berjalan di `bun:sqlite`
  lokal sekarang dan `drizzle-orm/d1` saat port Cloudflare nanti
  (`packages/db/drizzle.config.ts:4-14`, `packages/db/src/client.ts:18-22`).
- 100 deklarasi `sqliteTable` tersebar di `packages/db/src/schema/*`:
  `identity.ts` (12), `channels.ts` (15), `scheduling.ts` (14), `media.ts` (24),
  `misc.ts` (16), `analytics.ts` (6), `notifications.ts` (6),
  `engagement.ts` (4), `billing.ts` (3); helper bersama di `_shared.ts`,
  konstanta enum di `enums.ts`, re-export di `index.ts`.
  Dari 100 tersebut, 99 tabel snake_case + `StripeEvent` (`paymentEvents` di
  `billing.ts:71`). Seluruhnya diekspor dari `@penglaris/db`
  (`packages/db/src/index.ts:1`).
- Konvensi kolom di `schema/_shared.ts:6-39`: `createId()` =
  `crypto.randomUUID()` (Web Standards, aman di D1), waktu `integer` epoch
  milidetik (`createdAtColumn`, `updatedAtColumn`), `booleanColumn`,
  `jsonColumn<T>`, dan `enumCheck` (CHECK constraint menggantikan enum native).
- Migrasi ter-commit: `packages/db/drizzle/0000_boring_rafael_vega.sql` dan
  `0001_peaceful_salo.sql` (2 file). `drizzle.config.ts` menunjuk
  `./src/schema/index.ts` → `./drizzle`, `url: process.env.DB_PATH ?? './dev.db'`.

## Workflow perubahan skema

1. Edit file di `packages/db/src/schema/*.ts`. Kolom baru wajib **nullable
   atau punya default** agar data existing tidak rusak; hindari rename/drop
   destruktif (bila terpaksa, pakai expand-contract bertahap dan minta
   keputusan PM terlebih dahulu).
2. Generate migrasi:
   ```bash
   bun run --cwd packages/db db:generate   # "bunx drizzle-kit generate"
   ```
   Periksa SQL baris per baris sebelum commit; commit file `.sql` baru
   bersama perubahan schema. **Jangan** hand-edit file migrasi yang sudah
   ter-commit.
3. Regenerasi tipe bila diperlukan lewat `bun run --cwd packages/db build`
   (`bunx tsc --noEmit`); jalankan `bun run test` dari root.
4. Untuk instance SQLite lokal/dev, `apps/api/src/index.ts:31` memanggil
   `applyMigrations(sqlite)` saat startup; test memanggil helper yang sama
   (`packages/db/src/testing/migrate.ts:6-19`, menjalankan tiap pernyataan
   dipisah `--> statement-breakpoint` dengan `PRAGMA foreign_keys = ON`).

**Dilarang** menjalankan `drizzle-kit push` atau migrasi destruktif terhadap
database bersama/production; tidak ada koneksi Postgres di stack ini dan
`.env.example` tidak mendeklarasikan `DATABASE_URL`.

## Klien & batas API Bun

Satu-satunya tempat API Bun-specific pada lapisan data adalah
`packages/db/src/client.ts:1-29` (`import { Database } from 'bun:sqlite'`,
`drizzle-orm/bun-sqlite`). Definisi di `src/schema/*` **dilarang** mengimpor
`bun:sqlite` agar tetap kompatibel dengan `drizzle-orm/d1`.

```ts
import { createLocalDb, applyMigrations } from '@penglaris/db';

const local = createLocalDb();          // process.env.DB_PATH ?? ':memory:'
applyMigrations(local.sqlite);
// ... gunakan local.db (LocalDbClient)
local.close();
```

`createLocalDb` menerima `{ path?: string }`; ` ':memory:' ` dipakai seluruh
suite test agar isolasi dan tanpa file sisa. `LocalDbClient` adalah tipe
`ReturnType<typeof drizzle<typeof schema>>` yang dipakai routes/services.

## Seed

- `seedRbacCatalog(db)` (`packages/db/src/seed/rbac.ts:106-162`, katalog di
  `:9-103`) idempoten:
  18 resource × 5 action = 90 permission + 5 peran sistem (`owner`, `admin`,
  `editor`, `member`, `viewer`). Dipanggil di `apps/api/src/index.ts:32`.
- `seedDevData(db)` (`packages/db/src/seed/dev.ts:47-122`, konstanta dev di
  `:15-18`) idempoten, untuk
  dev lokal SQLite: RBAC + user `dev@penglaris.local` (PBKDF2 cocok dengan
  `apps/api/src/lib/crypto.ts:hashPassword`), `userProfiles`, org
  `Org Demo Penglaris`, membership `owner`, dan 1 channel contoh
  `dev-channel-1` dengan `disabled: true` (tidak pernah egress).
  Impor langsung dari `@penglaris/db/...` atau `packages/db/src/seed/dev.ts`;
  tidak diekspor dari index root agar tetap terpisah dari produksi.
- Keduanya dibuktikan idempoten oleh `rbac.test.ts` dan `dev.test.ts`.

## Aturan query & isolasi org

- Filter `organizationId` selalu berasal dari konteks sesi terverifikasi
  (`c.get('orgId')` dari `lib/org-context.ts:9-43` atau bind membership),
  **bukan** dari body/query/header client mentah.
- Gunakan parameter Drizzle (`eq`, `and`, `isNull`), jangan menyusun SQL
  mentah dengan input pengguna. `enumCheck` hanya memakai konstanta statis.
- Saat menambah kolom/relasi baru, perbarui `schema/index.ts` bila menambah
  file schema baru agar `drizzle(...)` dan `LocalDbClient` mengenalinya.

## Gate

```bash
bun run --cwd packages/db test    # 8 pass, 0 fail (baseline)
bun run --cwd packages/db build   # tsc --noEmit
bun run test                      # root: api + web + db
```
