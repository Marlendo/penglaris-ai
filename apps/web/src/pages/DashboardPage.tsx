import { Link } from 'react-router';
import { useMe } from '../auth/AuthProvider';
import { useOrganizations } from '../auth/OrgProvider';
import { Badge, LinkButton } from '../components/ui/button';
import { CalendarIcon, ChannelsIcon, TeamIcon } from '../components/ui/icons';

const PENDING_AREAS = [
  {
    icon: CalendarIcon,
    title: 'Kalender dan jadwal',
    description:
      'Daftar postingan, kalender, dan status publikasi akan tampil setelah area penjadwalan tersedia. Belum ada data jadwal yang ditampilkan saat ini.',
  },
  {
    icon: ChannelsIcon,
    title: 'Channel dan koneksi',
    description:
      'Daftar channel yang terhubung akan tampil setelah pengelolaan channel tersedia. Belum ada koneksi yang ditampilkan saat ini.',
  },
  {
    icon: TeamIcon,
    title: 'Ringkasan aktivitas tim',
    description:
      'Ringkasan aktivitas dan analisis hasil publikasi akan hadir saat data yang bersumber dari layanan penjadwalan tersedia.',
  },
] as const;

export function DashboardPage() {
  const { user } = useMe();
  const { status, activeOrg } = useOrganizations();

  return (
    <div className="space-y-8">
      <header className="flex flex-wrap items-start justify-between gap-4 border-b border-line-soft pb-6">
        <div className="min-w-0 space-y-3">
          <p className="text-xs font-bold uppercase tracking-[0.14em] text-brand-ink">
            Ruang kerja
          </p>
          <h1 className="text-3xl font-bold tracking-tight text-ink sm:text-4xl">
            Dasbor
          </h1>
          <p className="max-w-2xl text-base leading-7 text-ink-muted">
            Ringkasan ruang kerja Penglaris AI. Mulai dari organisasi aktif,
            lalu susun kalender dan jadwal konten saat layanan tersebut siap.
          </p>
        </div>
        <Badge tone="positive">Ruang kerja siap</Badge>
      </header>

      <section aria-label="Konteks ruang kerja" className="grid gap-4 sm:grid-cols-3">
        <article className="rounded-xl border border-line-soft bg-panel p-5 shadow-panel">
          <p className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
            Organisasi aktif
          </p>
          <p className="mt-2 truncate text-lg font-bold text-ink">
            {status === 'loading'
              ? 'Memuat…'
              : activeOrg?.name || 'Belum ada organisasi'}
          </p>
        </article>
        <article className="rounded-xl border border-line-soft bg-panel p-5 shadow-panel">
          <p className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
            Akun masuk
          </p>
          <p className="mt-2 truncate text-lg font-bold text-ink">
            {user?.name || user?.email || 'Pengguna'}
          </p>
        </article>
        <article className="rounded-xl border border-line-soft bg-panel p-5 shadow-panel">
          <p className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
            Status data kalender
          </p>
          <p className="mt-2 text-lg font-bold text-ink">Menunggu layanan</p>
        </article>
      </section>

      {status !== 'loading' && !activeOrg && (
        <section
          aria-labelledby="butuh-organisasi"
          className="rounded-xl border border-line bg-nav p-6 shadow-panel sm:p-7"
        >
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-2">
              <h2
                id="butuh-organisasi"
                className="text-lg font-bold tracking-tight text-ink"
              >
                Mulai dengan membuat organisasi
              </h2>
              <p className="max-w-xl text-sm leading-6 text-ink-muted">
                Organisasi menjadi wadah bagi kalender, channel, dan anggota tim
                Anda. Belum ada organisasi pada akun ini.
              </p>
            </div>
            <LinkButton to="/organizations">Buat organisasi</LinkButton>
          </div>
        </section>
      )}

      <section aria-labelledby="area-fondasi" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2
            id="area-fondasi"
            className="text-xl font-bold tracking-tight text-ink"
          >
            Area yang sedang disiapkan
          </h2>
          <Link
            to="/tentang"
            className="inline-flex min-h-11 items-center text-sm font-semibold text-brand-ink hover:underline"
          >
            Tentang Penglaris AI
          </Link>
        </div>
        <div className="grid gap-4 md:grid-cols-3">
          {PENDING_AREAS.map(({ icon: Icon, title, description }) => (
            <article
              key={title}
              className="rounded-xl border border-line-soft bg-panel p-6 shadow-panel"
            >
              <div className="mb-4 inline-flex h-11 w-11 items-center justify-center rounded-lg bg-brand-tint text-brand-ink">
                <Icon size={22} />
              </div>
              <h3 className="text-base font-bold tracking-tight text-ink">
                {title}
              </h3>
              <p className="mt-2 text-sm leading-6 text-ink-muted">
                {description}
              </p>
            </article>
          ))}
        </div>
      </section>
    </div>
  );
}
