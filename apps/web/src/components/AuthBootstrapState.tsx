import { useMe } from '../auth/AuthProvider';
import { PageSkeleton } from './States';
import { Button, LinkButton } from './ui/button';

/** 4 state untuk query `me` di level shell: loading skeleton + error jaringan manusiawi + retry. */
export function AuthBootstrapState({ children }: { children: React.ReactNode }) {
  const { status, error, retry } = useMe();

  if (status === 'loading') return <PageSkeleton />;

  if (status === 'error') {
    return (
      <section
        role="alert"
        className="rounded-xl border border-line bg-panel p-6 shadow-panel sm:p-8"
      >
        <div className="flex flex-col items-start gap-3">
          <h1 className="text-2xl font-bold tracking-tight text-ink">
            Belum dapat memuat sesi
          </h1>
          <p className="max-w-xl text-sm leading-6 text-ink-muted">
            {error?.message ||
              'Tidak dapat terhubung ke layanan. Periksa koneksi lalu coba lagi.'}
          </p>
          <div className="mt-2 flex flex-wrap gap-3">
            <Button onClick={retry}>Coba lagi</Button>
            <LinkButton to="/auth/login" variant="secondary">
              Buka halaman masuk
            </LinkButton>
          </div>
        </div>
      </section>
    );
  }

  return <>{children}</>;
}
