import { getPostDayKey, POST_STATE_LABELS, type Post } from '../../api/posts';
import { Badge } from '../ui/button';

const WEEKDAYS = ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'] as const;
const MONTH_FORMAT = new Intl.DateTimeFormat('id-ID', {
  month: 'long',
  year: 'numeric',
});

function dayKey(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function CalendarMonth({
  month,
  posts,
  selectedDay,
  onSelectDay,
  onSelectPost,
}: {
  month: Date;
  posts: Post[];
  selectedDay: string | null;
  onSelectDay: (day: string | null) => void;
  onSelectPost: (post: Post) => void;
}) {
  const year = month.getFullYear();
  const monthIndex = month.getMonth();
  const first = new Date(year, monthIndex, 1);
  // Senin = 0 … Minggu = 6
  const leading = (first.getDay() + 6) % 7;
  const daysInMonth = new Date(year, monthIndex + 1, 0).getDate();
  const cells = Array.from({ length: leading + daysInMonth }, (_, i) =>
    i < leading ? null : new Date(year, monthIndex, i - leading + 1),
  );

  const byDay = new Map<string, Post[]>();
  for (const post of posts) {
    const key = getPostDayKey(post);
    if (!key) continue;
    const list = byDay.get(key) || [];
    list.push(post);
    byDay.set(key, list);
  }

  const dayPosts = selectedDay ? (byDay.get(selectedDay) || []) : [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-xl font-bold tracking-tight text-ink">
          {MONTH_FORMAT.format(month)}
        </h2>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => onSelectDay(null)}
            className="min-h-11 rounded-lg border border-line bg-panel px-3 text-sm font-semibold text-ink hover:bg-hover"
          >
            Bulan ini
          </button>
        </div>
      </div>

      <div className="overflow-hidden rounded-xl border border-line bg-panel shadow-panel">
        <div className="grid grid-cols-7 border-b border-line bg-nav">
          {WEEKDAYS.map((day) => (
            <div
              key={day}
              className="px-2 py-2 text-center text-xs font-bold uppercase tracking-wider text-ink-muted"
            >
              {day}
            </div>
          ))}
        </div>
        <div className="grid grid-cols-7">
          {cells.map((date, index) => {
            if (!date) {
              return <div key={`blank-${index}`} className="min-h-[84px] border-b border-e border-line-soft bg-soft/50" />;
            }
            const key = dayKey(date);
            const items = byDay.get(key) || [];
            const active = selectedDay === key;
            return (
              <button
                key={key}
                type="button"
                onClick={() => onSelectDay(active ? null : key)}
                aria-pressed={active}
                aria-label={`${date.getDate()} ${MONTH_FORMAT.format(month)}, ${items.length} postingan`}
                className={[
                  'flex min-h-[84px] flex-col items-start gap-1 border-b border-e border-line-soft p-2 text-start transition-colors duration-150 hover:bg-hover',
                  active ? 'bg-brand-tint' : 'bg-panel',
                ].join(' ')}
              >
                <span className="text-sm font-bold tabular-nums text-ink">
                  {date.getDate()}
                </span>
                {items.length > 0 && (
                  <span className="rounded bg-brand-tint px-1.5 py-0.5 text-[11px] font-semibold text-brand-ink">
                    {items.length} postingan
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {selectedDay && (
        <section aria-label="Postingan pada tanggal terpilih" className="space-y-3">
          <h3 className="text-lg font-bold text-ink">
            Postingan pada {selectedDay}
          </h3>
          {dayPosts.length === 0 ? (
            <p className="rounded-xl border border-line-soft bg-panel p-5 text-sm text-ink-muted">
              Tidak ada postingan pada tanggal ini.
            </p>
          ) : (
            <ul className="grid gap-3 sm:grid-cols-2">
              {dayPosts.map((post) => (
                <li key={post.id || `${post.publishDate}-${post.content}`}>
                  <button
                    type="button"
                    onClick={() => onSelectPost(post)}
                    className="flex w-full flex-col items-start gap-2 rounded-xl border border-line bg-panel p-4 text-start shadow-panel hover:bg-hover"
                  >
                    <div className="flex w-full flex-wrap items-center justify-between gap-2">
                      <span className="truncate text-sm font-bold text-ink">
                        {post.title || post.content.slice(0, 60)}
                      </span>
                      <Badge>{POST_STATE_LABELS[post.state]}</Badge>
                    </div>
                    <p className="line-clamp-2 text-sm text-ink-muted">
                      {post.content}
                    </p>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}
