import { describe, expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import type { ReactElement } from 'react';

const renderWithRouter = (node: ReactElement) =>
  renderToStaticMarkup(<MemoryRouter>{node}</MemoryRouter>);
import { ApiError } from '../api/client';
import { normalizeAnalytics } from '../api/analytics';
import { normalizePosts } from '../api/posts';
import { AnalyticsSectionView, PostsSectionView } from './DashboardPage';

describe('dashboard empty analytics jujur tanpa angka palsu', () => {
  test('normalizer empty:true → hasData false, kpis kosong (tanpa 0 palsu)', () => {
    const summary = normalizeAnalytics({
      summary: {
        range: { from: '2027-04-01', to: '2027-04-30' },
        dataSource: 'snapshots',
        empty: true,
        kpis: [],
        series: {},
        byChannel: [],
      },
    });
    expect(summary.hasData).toBe(false);
    expect(summary.kpis).toEqual([]);
    const markup = renderWithRouter(      <AnalyticsSectionView
        status="empty"
        summary={summary}
        error={null}
        onRetry={() => {}}
      />,
    );
    expect(markup).toContain('Belum ada data analitik');
    expect(markup).toContain('Buat postingan');
    expect(markup).not.toContain('tabular-nums');
    expect(markup).not.toContain('>0<');
  });

  test('status ready menampilkan label & total terformat dari BE', () => {
    const summary = normalizeAnalytics({
      summary: {
        range: { from: '2027-04-01', to: '2027-04-30' },
        dataSource: 'snapshots',
        empty: false,
        kpis: [
          {
            metric: 'views',
            label: 'Views',
            format: 'number',
            total: 1234,
            previousTotal: 1000,
            percentageChange: 23.4,
          },
        ],
        series: {},
        byChannel: [],
      },
    });
    const markup = renderWithRouter(      <AnalyticsSectionView
        status="ready"
        summary={summary}
        error={null}
        onRetry={() => {}}
      />,
    );
    expect(markup).toContain('Tayangan');
    expect(markup).toContain('1.234');
    expect(markup).toContain('Dari data tersimpan');
    expect(markup).not.toContain('snapshots');
  });
});

describe('section error terisolasi (402/403 tidak menumbangkan halaman)', () => {
  test('analytics 402/403 → pesan manusiawi dari mapApiError; section postingan tetap jalan', () => {
    const billingMarkup = renderWithRouter(      <AnalyticsSectionView
        status="error"
        summary={null}
        error={new ApiError('PAYMENT_REQUIRED', 402)}
        onRetry={() => {}}
      />,
    );
    expect(billingMarkup).toContain('Bagian ini belum dapat diakses');
    expect(billingMarkup).toContain('Bagian lain pada dasbor tetap tersedia');
    expect(billingMarkup).not.toContain('PAYMENT_REQUIRED');
    expect(billingMarkup).toContain('Coba lagi');

    const forbiddenMarkup = renderWithRouter(      <AnalyticsSectionView
        status="error"
        summary={null}
        error={new ApiError('FORBIDDEN', 403)}
        onRetry={() => {}}
      />,
    );
    expect(forbiddenMarkup).not.toContain('FORBIDDEN');
    expect(forbiddenMarkup).toContain('Coba lagi');

    const posts = normalizePosts({
      posts: [
        {
          id: 'post_secret',
          content: 'Konten uji',
          title: 'Judul Uji',
          state: 'QUEUE',
          publishDate: '2027-05-01T10:00:00.000Z',
        },
      ],
    });
    const postsMarkup = renderWithRouter(      <PostsSectionView
        status="ready"
        posts={posts}
        error={null}
        onRetry={() => {}}
      />,
    );
    expect(postsMarkup).toContain('Judul Uji');
    expect(postsMarkup).toContain('Terjadwal');
    expect(postsMarkup).toContain('/posts/post/post_secret');
    expect(postsMarkup).not.toContain('post_secret</');
  });

  test('postingan error tidak memengaruhi section analytics', () => {
    const errorMarkup = renderWithRouter(      <PostsSectionView
        status="error"
        posts={[]}
        error={new ApiError('NETWORK_ERROR', 0)}
        onRetry={() => {}}
      />,
    );
    expect(errorMarkup).toContain('Data belum dapat dimuat');
    expect(errorMarkup).toContain('Coba lagi');
    expect(errorMarkup).not.toContain('NETWORK_ERROR');
  });
});
