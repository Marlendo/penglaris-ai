import { useCallback, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { postApi, POST_STATE_LABELS, type Post } from '../api/posts';
import { useOrganizations } from '../auth/OrgProvider';
import { CalendarMonth } from '../components/posts/CalendarMonth';
import { PostForm } from '../components/posts/PostForm';
import { Badge } from '../components/ui/button';
import { EmptyState } from '../components/ui/empty-state';
import { Button } from '../components/ui/form/button';
import { Select } from '../components/ui/form/select';
import { OverflowTabs } from '../components/ui/overflow-tabs';
import { PageSkeleton } from '../components/States';
import { usePostQuery } from '../hooks/use-post-query';

const STATE_OPTIONS = [
  { value: '', label: 'Semua status' },
  { value: 'DRAFT', label: 'Draf' },
  { value: 'QUEUE', label: 'Terjadwal' },
  { value: 'PUBLISHED', label: 'Terbit' },
  { value: 'ERROR', label: 'Gagal terbit' },
] as const;

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

function monthRange(month: Date): { from: string; to: string; key: string } {
  const year = month.getFullYear();
  const index = month.getMonth();
  const last = new Date(year, index + 1, 0).getDate();
  const key = `${year}-${pad(index + 1)}`;
  return {
    from: `${key}-01`,
    to: `${key}-${pad(last)}`,
    key,
  };
}

function ErrorPanel({
  message,
  onRetry,
  title,
}: {
  message: string;
  onRetry: () => void;
  title: string;
}) {
  return (
    <section
      role="alert"
      className="rounded-xl border border-line bg-panel p-6 shadow-panel sm:p-8"
    >
      <div className="flex flex-col items-start gap-3">
        <h2 className="text-base font-bold text-ink">{title}</h2>
        <p className="max-w-xl text-sm leading-6 text-ink-muted">{message}</p>
        <Button onClick={onRetry} className="mt-1">
          Coba lagi
        </Button>
      </div>
    </section>
  );
}

export function PostsPage() {
  const { activeOrg } = useOrganizations();
  const navigate = useNavigate();
  const [tab, setTab] = useState<'daftar' | 'kalender'>('daftar');
  const [stateFilter, setStateFilter] = useState('');
  const [monthOffset, setMonthOffset] = useState(0);
  const [selectedDay, setSelectedDay] = useState<string | null>(null);
  const [formKey, setFormKey] = useState(0);
  const formRef = useRef<HTMLDivElement | null>(null);

  const today = new Date();
  const month = new Date(today.getFullYear(), today.getMonth() + monthOffset, 1);
  const range = monthRange(month);

  const loadList = useCallback(
    () => postApi.list(stateFilter ? { state: stateFilter } : undefined),
    [stateFilter],
  );
  const loadCalendar = useCallback(
    () => postApi.calendar(range.from, range.to),
    [range.from, range.to],
  );

  const list = usePostQuery(`list:${stateFilter}`, loadList);
  const calendar = usePostQuery(`calendar:${range.key}`, loadCalendar);

  const focusForm = () => {
    setTab('daftar');
    formRef.current?.scrollIntoView({ block: 'center' });
    document.getElementById('post-content')?.focus();
  };

  const createPost = async (payload: Parameters<typeof postApi.create>[0]) => {
    await postApi.create(payload);
    setFormKey((n) => n + 1);
    await list.refetch();
    await calendar.refetch();
  };

  const openDetail = (post: Post) => {
    navigate(`/posts/post/${encodeURIComponent(post.id)}`);
  };

  return (
    <div className="space-y-8">
      <header className="flex flex-wrap items-start justify-between gap-4 border-b border-line-soft pb-6">
        <div className="min-w-0 space-y-3">
          <p className="text-xs font-bold uppercase tracking-[0.14em] text-brand-ink">
            Penjadwalan konten
          </p>
          <h1 className="text-3xl font-bold tracking-tight text-ink sm:text-4xl">
            Postingan
          </h1>
          <p className="max-w-2xl text-base leading-7 text-ink-muted">
            Susun konten, atur waktu terbit, dan pantau jadwal dalam satu
            kalender{activeOrg ? ` untuk ${activeOrg.name}` : ''}.
          </p>
        </div>
        <Button onClick={focusForm}>Buat postingan</Button>
      </header>

      <OverflowTabs
        items={[
          { key: 'daftar', label: 'Daftar' },
          { key: 'kalender', label: 'Kalender' },
        ]}
        activeKey={tab}
        onSelect={(key) => setTab(key as 'daftar' | 'kalender')}
        variant="underline"
        semantics="tabs"
        ariaLabel="Pilih tampilan postingan"
        listAriaLabel="Tampilan postingan"
      />

      <div className="grid gap-6 lg:grid-cols-3">
        <section className="min-w-0 space-y-5 lg:col-span-2" aria-label="Data postingan">
          {tab === 'daftar' ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-lg font-bold text-ink">Daftar postingan</h2>
                <div className="w-full sm:w-48">
                  <Select
                    name="stateFilter"
                    label="Saring status"
                    value={stateFilter}
                    onChange={(e) => setStateFilter(e.target.value)}
                  >
                    {STATE_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </Select>
                </div>
              </div>

              {list.status === 'loading' && <PageSkeleton />}
              {list.status === 'error' && (
                <ErrorPanel
                  title="Daftar postingan belum dapat dimuat"
                  message={
                    list.error?.message ||
                    'Tidak dapat terhubung ke layanan. Periksa koneksi lalu coba lagi.'
                  }
                  onRetry={list.retry}
                />
              )}
              {list.status === 'empty' && (
                <EmptyState
                  title="Belum ada postingan"
                  description="Buat postingan pertama lalu tentukan status draf atau jadwal terbitnya."
                  action={<Button onClick={focusForm}>Buat postingan</Button>}
                />
              )}
              {list.status === 'ready' && (
                <ul className="grid gap-3">
                  {list.posts.map((post) => (
                    <li
                      key={post.id}
                      className="rounded-xl border border-line bg-panel p-5 shadow-panel"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0 flex-1 space-y-1">
                          <h3 className="truncate text-base font-bold text-ink">
                            {post.title || post.content.slice(0, 70)}
                          </h3>
                          <p className="line-clamp-2 text-sm leading-6 text-ink-muted">
                            {post.content}
                          </p>
                        </div>
                        <Badge>{POST_STATE_LABELS[post.state]}</Badge>
                      </div>
                      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-line-soft pt-3 text-xs text-ink-muted">
                        <span>
                          {post.publishAt
                            ? new Intl.DateTimeFormat('id-ID', {
                                dateStyle: 'medium',
                                timeStyle: 'short',
                              }).format(new Date(post.publishAt))
                            : 'Belum dijadwalkan'}
                          {post.channelName ? ` · ${post.channelName}` : ''}
                        </span>
                        <Link
                          to={`/posts/post/${encodeURIComponent(post.id)}`}
                          className="min-h-11 inline-flex items-center font-semibold text-brand-ink hover:underline"
                        >
                          Lihat detail
                        </Link>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-lg font-bold text-ink">Kalender bulanan</h2>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setMonthOffset((n) => n - 1);
                      setSelectedDay(null);
                    }}
                    className="min-h-11 rounded-lg border border-line bg-panel px-3 text-sm font-semibold text-ink hover:bg-hover"
                  >
                    Bulan sebelumnya
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMonthOffset((n) => n + 1);
                      setSelectedDay(null);
                    }}
                    className="min-h-11 rounded-lg border border-line bg-panel px-3 text-sm font-semibold text-ink hover:bg-hover"
                  >
                    Bulan berikutnya
                  </button>
                </div>
              </div>

              {calendar.status === 'loading' && <PageSkeleton />}
              {calendar.status === 'error' && (
                <ErrorPanel
                  title="Kalender belum dapat dimuat"
                  message={
                    calendar.error?.message ||
                    'Tidak dapat terhubung ke layanan. Periksa koneksi lalu coba lagi.'
                  }
                  onRetry={calendar.retry}
                />
              )}
              {calendar.status === 'empty' && (
                <>
                  <EmptyState
                    title="Belum ada jadwal pada bulan ini"
                    description="Buat postingan berstatus terjadwal untuk melihatnya di kalender."
                    action={<Button onClick={focusForm}>Buat postingan</Button>}
                  />
                  <CalendarMonth
                    month={month}
                    posts={[]}
                    selectedDay={selectedDay}
                    onSelectDay={setSelectedDay}
                    onSelectPost={openDetail}
                  />
                </>
              )}
              {calendar.status === 'ready' && (
                <CalendarMonth
                  month={month}
                  posts={calendar.posts}
                  selectedDay={selectedDay}
                  onSelectDay={setSelectedDay}
                  onSelectPost={openDetail}
                />
              )}
            </>
          )}
        </section>

        <aside
          ref={formRef}
          aria-labelledby="form-postingan"
          className="rounded-xl border border-line bg-nav p-6 shadow-panel sm:p-7"
        >
          <h2
            id="form-postingan"
            className="text-lg font-bold tracking-tight text-ink"
          >
            Buat postingan
          </h2>
          <p className="mt-2 text-sm leading-6 text-ink-muted">
            Simpan sebagai draf atau tentukan waktu terbit untuk menjadwalkannya.
          </p>
          <div className="mt-5">
            <PostForm
              key={formKey}
              submitLabel="Simpan postingan"
              onSubmit={createPost}
            />
          </div>
        </aside>
      </div>
    </div>
  );
}
