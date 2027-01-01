import { Link, useRouteError } from 'react-router';
import { Badge, Button, LinkButton } from './ui/button';

/** Kerangka muat untuk layar dengan data; dipakai bersama saat area data hadir. */
export function PageSkeleton() {
  return (
    <div
      role="status"
      aria-label="Memuat halaman"
      className="space-y-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-3">
          <div className="h-4 w-36 animate-pulse rounded bg-soft" />
          <div className="h-9 w-72 max-w-full animate-pulse rounded-lg bg-soft" />
          <div className="h-5 w-96 max-w-full animate-pulse rounded bg-soft" />
        </div>
        <div className="h-8 w-28 animate-pulse rounded-full bg-soft" />
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        {[0, 1, 2].map((item) => (
          <div
            key={item}
            className="h-24 animate-pulse rounded-xl border border-line-soft bg-panel"
          />
        ))}
      </div>
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="h-64 animate-pulse rounded-xl border border-line-soft bg-panel lg:col-span-2" />
        <div className="h-64 animate-pulse rounded-xl border border-line-soft bg-panel" />
      </div>
    </div>
  );
}

/** Keadaan kosong terstruktur dengan aksi lanjut yang nyata. */
export function EmptyState({
  title,
  description,
  actionTo,
  actionLabel,
}: {
  title: string;
  description: string;
  actionTo?: string;
  actionLabel?: string;
}) {
  return (
    <section className="rounded-xl border border-line bg-panel p-6 shadow-panel sm:p-8">
      <div className="flex flex-col items-start gap-3">
        <Badge>Belum ada konten</Badge>
        <h2 className="text-lg font-bold tracking-tight text-ink">{title}</h2>
        <p className="max-w-xl text-sm leading-6 text-ink-muted">{description}</p>
        {actionTo && actionLabel ? (
          <LinkButton to={actionTo} className="mt-2">
            {actionLabel}
          </LinkButton>
        ) : null}
      </div>
    </section>
  );
}

/** Keadaan gagal manusiawi: tanpa detail teknis, dengan aksi muat ulang. */
export function RouteErrorState() {
  useRouteError();

  return (
    <section
      role="alert"
      className="rounded-xl border border-line bg-panel p-6 shadow-panel sm:p-8"
    >
      <div className="flex flex-col items-start gap-3">
        <Badge>Halaman belum termuat</Badge>
        <h1 className="text-2xl font-bold tracking-tight text-ink">
          Terjadi kendala saat membuka halaman
        </h1>
        <p className="max-w-xl text-sm leading-6 text-ink-muted">
          Coba muat ulang halaman. Jika kendala masih berlanjut, kembali ke beranda
          lalu buka kembali menu yang Anda tuju.
        </p>
        <div className="mt-2 flex flex-wrap gap-3">
          <Button onClick={() => window.location.reload()}>Muat ulang</Button>
          <LinkButton to="/" variant="secondary">
            Kembali ke beranda
          </LinkButton>
        </div>
      </div>
    </section>
  );
}

/** Rute tidak ditemukan: pesan jelas + aksi lanjut. */
export function NotFoundState() {
  return (
    <EmptyState
      title="Halaman yang Anda cari tidak tersedia"
      description="Alamat halaman mungkin telah berubah. Kembali ke beranda untuk melanjutkan mengatur jadwal konten Anda."
      actionTo="/"
      actionLabel="Kembali ke beranda"
    />
  );
}

export function BackHomeLink() {
  return (
    <Link
      to="/"
      className="inline-flex min-h-11 items-center text-sm font-semibold text-brand-ink hover:underline"
    >
      ← Kembali ke beranda
    </Link>
  );
}
