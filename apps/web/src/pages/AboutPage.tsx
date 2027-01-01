import { Badge, LinkButton } from '../components/ui/button';
import { BackHomeLink } from '../components/States';
import { useDocumentMeta } from '../hooks/use-document-meta';

const PRINCIPLES = [
  {
    title: 'Ruang kerja yang tertata',
    description:
      'Kalender menjadi pusat penyusunan konten, sehingga jadwal, draft, dan status terbit mudah dipantau bersama.',
  },
  {
    title: 'Channel dalam satu tempat',
    description:
      'Hubungkan channel sosial dan chat yang dipakai tim, lalu pilih tujuan publikasi saat menyusun jadwal.',
  },
  {
    title: 'Kolaborasi yang jelas',
    description:
      'Setiap anggota tim mengerjakan bagiannya dengan pembagian peran yang terbaca, tanpa berbagi kredensial pribadi.',
  },
] as const;

export function AboutPage() {
  useDocumentMeta('/tentang');

  return (
    <div className="space-y-8">
      <header className="flex flex-wrap items-start justify-between gap-4 border-b border-line-soft pb-6">
        <div className="min-w-0 space-y-3">
          <p className="text-xs font-bold uppercase tracking-[0.14em] text-brand-ink">
            Tentang Platform
          </p>
          <h1 className="text-3xl font-bold tracking-tight text-ink sm:text-4xl">
            Tentang Penglaris AI
          </h1>
          <p className="max-w-2xl text-base leading-7 text-ink-muted">
            Penglaris AI dibangun untuk membantu tim menjaga konsistensi publikasi:
            dari menyusun ide, menetapkan jadwal, hingga memantau hasil di setiap
            channel.
          </p>
        </div>
        <Badge tone="positive">Satu ruang kerja</Badge>
      </header>

      <section aria-labelledby="prinsip" className="space-y-4">
        <h2 id="prinsip" className="text-xl font-bold tracking-tight text-ink">
          Prinsip yang kami pakai
        </h2>
        <div className="grid gap-4 md:grid-cols-3">
          {PRINCIPLES.map(({ title, description }, index) => (
            <article
              key={title}
              className="rounded-xl border border-line-soft bg-panel p-6 shadow-panel"
            >
              <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-brand-tint text-xs font-bold tabular-nums text-brand-ink">
                {String(index + 1).padStart(2, '0')}
              </span>
              <h3 className="mt-4 text-base font-bold tracking-tight text-ink">
                {title}
              </h3>
              <p className="mt-2 text-sm leading-6 text-ink-muted">
                {description}
              </p>
            </article>
          ))}
        </div>
      </section>

      <section
        aria-labelledby="langkah-selanjutnya"
        className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-line bg-nav p-6 shadow-panel sm:p-7"
      >
        <div className="space-y-2">
          <h2
            id="langkah-selanjutnya"
            className="text-lg font-bold tracking-tight text-ink"
          >
            Mulai dari kalender
          </h2>
          <p className="max-w-xl text-sm leading-6 text-ink-muted">
            Kembali ke beranda untuk melihat gambaran alur penyusunan jadwal dan
            hal-hal yang dapat dikelola di Penglaris AI.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <BackHomeLink />
          <LinkButton to="/auth/register">Buat akun</LinkButton>
        </div>
      </section>
    </div>
  );
}
