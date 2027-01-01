import { Link } from 'react-router';
import { Badge, LinkButton } from '../components/ui/button';
import {
  CalendarIcon,
  ChannelsIcon,
  TeamIcon,
} from '../components/ui/icons';
import { useDocumentMeta } from '../hooks/use-document-meta';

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

/** Halaman landing publik: tanpa fetch terautentikasi, tanpa angka harga/kuota. */
export function HomePage() {
  useDocumentMeta('/');

  return (
    <div className="space-y-10">
      <section
        aria-labelledby="hero-landing"
        className="rounded-2xl border border-line bg-nav p-6 shadow-panel sm:p-10"
      >
        <div className="grid items-center gap-8 lg:grid-cols-5">
          <div className="space-y-5 lg:col-span-3">
            <div className="flex flex-wrap items-center gap-3">
              <Badge tone="positive">Platform Penjadwalan Konten</Badge>
              <span className="text-xs font-semibold uppercase tracking-[0.14em] text-brand-ink">
                Penglaris AI
              </span>
            </div>
            <h1
              id="hero-landing"
              className="text-3xl font-bold tracking-tight text-ink sm:text-5xl sm:leading-[1.12]"
            >
              Atur jadwal konten, terbit tepat waktu
            </h1>
            <p className="max-w-2xl text-base leading-7 text-ink-muted">
              Penglaris AI menyatukan kalender, channel, dan pustaka media dalam satu
              ruang kerja agar tim Anda dapat menyusun serta mempublikasikan konten
              secara teratur.
            </p>
            <div className="flex flex-wrap items-center gap-3">
              <LinkButton to="/auth/register">Buat akun gratis</LinkButton>
              <LinkButton to="/auth/login" variant="secondary">
                Masuk
              </LinkButton>
              <Link
                to="/tentang"
                className="inline-flex min-h-11 items-center text-sm font-semibold text-brand-ink hover:underline"
              >
                Kenali platform
              </Link>
            </div>
          </div>
          <aside
            aria-label="Ringkasan alur kerja"
            className="rounded-xl border border-line-soft bg-panel p-5 shadow-panel lg:col-span-2"
          >
            <p className="text-xs font-bold uppercase tracking-wider text-brand-ink">
              Satu ruang kerja
            </p>
            <ol className="mt-4 space-y-4">
              {WORKFLOW.map(({ step, title, description }) => (
                <li key={step} className="flex gap-3">
                  <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-brand-tint text-xs font-bold tabular-nums text-brand-ink">
                    {step}
                  </span>
                  <div className="min-w-0">
                    <h2 className="text-sm font-bold text-ink">{title}</h2>
                    <p className="mt-1 text-xs leading-5 text-ink-muted">{description}</p>
                  </div>
                </li>
              ))}
            </ol>
          </aside>
        </div>
      </section>

      <section aria-labelledby="fitur-utama" className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <h2 id="fitur-utama" className="text-2xl font-bold tracking-tight text-ink">
            Yang bisa Anda kelola
          </h2>
          <Badge>Fitur utama</Badge>
        </div>
        <div className="grid gap-4 sm:grid-cols-3">
          {HIGHLIGHTS.map(({ icon: Icon, title, description }) => (
            <article
              key={title}
              className="rounded-xl border border-line-soft bg-panel p-5 shadow-panel"
            >
              <div className="mb-4 inline-flex h-11 w-11 items-center justify-center rounded-lg bg-brand-tint text-brand-ink">
                <Icon size={22} />
              </div>
              <h3 className="text-base font-bold tracking-tight text-ink">{title}</h3>
              <p className="mt-2 text-sm leading-6 text-ink-muted">{description}</p>
            </article>
          ))}
        </div>
      </section>

      <section
        aria-labelledby="mulai-sekarang"
        className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-line bg-panel p-6 shadow-panel sm:p-8"
      >
        <div className="space-y-2">
          <h2
            id="mulai-sekarang"
            className="text-xl font-bold tracking-tight text-ink"
          >
            Mulai susun jadwal konten Anda
          </h2>
          <p className="max-w-xl text-sm leading-6 text-ink-muted">
            Buat organisasi, hubungkan channel, lalu susun postingan dari satu kalender.
          </p>
          <ul className="flex flex-wrap gap-x-5 gap-y-1 pt-1 text-xs text-ink-muted">
            {CAPABILITIES.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </div>
        <div className="flex flex-wrap gap-3">
          <LinkButton to="/auth/register">Daftar sekarang</LinkButton>
          <LinkButton to="/auth/login" variant="secondary">
            Sudah punya akun
          </LinkButton>
        </div>
      </section>
    </div>
  );
}
