import { SHARE_COPY, type ShareKind } from '../app/public-content';
import { Badge, LinkButton } from '../components/ui/button';
import { useDocumentMeta } from '../hooks/use-document-meta';

/**
 * Halaman share publik. Endpoint publik belum tersedia di BE baru, sehingga
 * halaman ini menampilkan keadaan "tidak tersedia" yang jujur tanpa mengarang
 * endpoint, data, atau menampilkan token tautan.
 */
export function SharePage({ kind }: { kind: ShareKind }) {
  useDocumentMeta(`/share/${kind}`);
  const copy = SHARE_COPY[kind];

  return (
    <div className="mx-auto w-full max-w-3xl space-y-6 py-6 sm:py-10">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line-soft pb-5">
        <div className="space-y-2">
          <p className="text-xs font-bold uppercase tracking-[0.14em] text-brand-ink">
            {copy.eyebrow}
          </p>
          <h1 className="text-2xl font-bold tracking-tight text-ink sm:text-3xl">
            {copy.heading}
          </h1>
        </div>
        <Badge>Tidak tersedia</Badge>
      </div>

      <section
        role="status"
        aria-labelledby="status-berbagi"
        className="rounded-xl border border-line bg-panel p-6 shadow-panel sm:p-8"
      >
        <h2 id="status-berbagi" className="text-lg font-bold tracking-tight text-ink">
          Konten tidak ditemukan atau tidak tersedia
        </h2>
        <p className="mt-3 max-w-xl text-sm leading-7 text-ink-muted">
          {copy.description}
        </p>
        <div className="mt-6 flex flex-wrap gap-3">
          <LinkButton to="/">Kembali ke beranda</LinkButton>
          <LinkButton to="/auth/login" variant="secondary">
            Masuk ke Penglaris AI
          </LinkButton>
        </div>
      </section>
    </div>
  );
}
