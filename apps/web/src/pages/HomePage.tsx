import { Badge, LinkButton } from '../components/ui/button';
import {
  CalendarIcon,
  ChannelsIcon,
  TeamIcon,
} from '../components/ui/icons';

const HIGHLIGHTS = [
  {
    icon: CalendarIcon,
    title: 'Kalender terpadu',
    description:
      'Susun konten dalam satu tampilan kalender agar jadwal harian dan mingguan terbaca dengan jelas.',
  },
  {
    icon: ChannelsIcon,
    title: 'Banyak channel',
    description:
      'Kelola koneksi ke berbagai channel sosial dan chat tanpa berpindah-pindah ruang kerja.',
  },
  {
    icon: TeamIcon,
    title: 'Kolaborasi tim',
    description:
      'Bagikan penyusunan jadwal dan pustaka media dengan anggota tim sesuai perannya.',
  },
] as const;

const WORKFLOW = [
  {
    step: '01',
    title: 'Susun konten',
    description:
      'Tulis caption, pilih lampiran dari pustaka media, dan rapikan draft sebelum dijadwalkan.',
  },
  {
    step: '02',
    title: 'Pilih channel dan waktu',
    description:
      'Tentukan channel tujuan serta waktu terbit yang sesuai dengan ritme audiens Anda.',
  },
  {
    step: '03',
    title: 'Pantau keberjalanan',
    description:
      'Lihat status setiap jadwal dari kalender dan evaluasi hasil publikasi di satu tempat.',
  },
] as const;

const CAPABILITIES = [
  'Penjadwalan postingan ke kalender',
  'Pengelolaan channel dan koneksinya',
  'Pustaka media untuk lampiran konten',
  'Ringkasan aktivitas dan riwayat publikasi',
] as const;

export function HomePage() {
  return (
    <div className="space-y-8">
      <header className="flex flex-wrap items-start justify-between gap-4 border-b border-line-soft pb-6">
        <div className="min-w-0 space-y-3">
          <p className="text-xs font-bold uppercase tracking-[0.14em] text-brand-ink">
            Platform Penjadwalan Konten
          </p>
          <h1 className="text-3xl font-bold tracking-tight text-ink sm:text-4xl">
            Atur jadwal konten, terbit tepat waktu
          </h1>
          <p className="max-w-2xl text-base leading-7 text-ink-muted">
            Penglaris AI menyatukan kalender, channel, dan pustaka media dalam satu
            ruang kerja agar tim Anda dapat menyusun serta mempublikasikan konten
            secara teratur.
          </p>
        </div>
        <div className="flex flex-col items-start gap-2 sm:items-end">
          <Badge tone="positive">Siap untuk mulai</Badge>
          <LinkButton to="/tentang" variant="secondary">
            Kenali platform
          </LinkButton>
        </div>
      </header>

      <section aria-label="Keunggulan utama" className="grid gap-4 sm:grid-cols-3">
        {HIGHLIGHTS.map(({ icon: Icon, title, description }) => (
          <article
            key={title}
            className="rounded-xl border border-line-soft bg-panel p-5 shadow-panel"
          >
            <div className="mb-4 inline-flex h-11 w-11 items-center justify-center rounded-lg bg-brand-tint text-brand-ink">
              <Icon size={22} />
            </div>
            <h2 className="text-base font-bold tracking-tight text-ink">{title}</h2>
            <p className="mt-2 text-sm leading-6 text-ink-muted">{description}</p>
          </article>
        ))}
      </section>

      <div className="grid gap-6 lg:grid-cols-3">
        <section
          aria-labelledby="cara-kerja"
          className="rounded-xl border border-line bg-panel p-6 shadow-panel sm:p-7 lg:col-span-2"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2
              id="cara-kerja"
              className="text-xl font-bold tracking-tight text-ink"
            >
              Alur kerja dari draft hingga terbit
            </h2>
            <Badge>Tiga langkah</Badge>
          </div>
          <ol className="mt-6 grid gap-4 sm:grid-cols-3">
            {WORKFLOW.map(({ step, title, description }) => (
              <li
                key={step}
                className="rounded-lg border border-line-soft bg-soft p-4"
              >
                <span className="inline-block text-xs font-bold tabular-nums tracking-wider text-brand-ink">
                  {step}
                </span>
                <h3 className="mt-2 text-sm font-bold text-ink">{title}</h3>
                <p className="mt-1.5 text-sm leading-6 text-ink-muted">
                  {description}
                </p>
              </li>
            ))}
          </ol>
        </section>

        <aside
          aria-labelledby="yang-bisa-dikelola"
          className="rounded-xl border border-line bg-nav p-6 shadow-panel sm:p-7"
        >
          <h2
            id="yang-bisa-dikelola"
            className="text-lg font-bold tracking-tight text-ink"
          >
            Yang bisa Anda kelola
          </h2>
          <ul className="mt-5 space-y-3">
            {CAPABILITIES.map((item) => (
              <li key={item} className="flex items-start gap-3 text-sm text-ink">
                <span
                  aria-hidden="true"
                  className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-brand"
                />
                <span className="leading-6">{item}</span>
              </li>
            ))}
          </ul>
          <p className="mt-6 border-t border-line pt-4 text-xs leading-5 text-ink-muted">
            Semua jadwal tersusun rapi agar publikasi tetap konsisten tanpa perlu
            mengunggah ulang konten satu per satu.
          </p>
        </aside>
      </div>
    </div>
  );
}
