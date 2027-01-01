import { isValidElement } from 'react';
import { describe, expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import { BillingStatusPanel } from '../pages/BillingPage';
import {
  BILLING_DISABLED_COPY,
  GATE_ALLOWED_COPY,
  GATE_BLOCKED_COPY,
  GATED_FEATURES,
  gateNoticeFor,
  toBillingView,
} from './billing';
import { normalizeSubscription, type SubscriptionDisplay } from './settings';

const BASE_ROW = {
  id: 'sub_internal_secret',
  tier: 'PRO',
  period: 'MONTHLY',
  totalChannels: 5,
  isLifetime: false,
  pendingTier: null,
  cancelAt: null,
  gracePeriodEnd: null,
  extraStorageGb: 0,
  createdAt: '2027-01-01T09:00:00.000Z',
  updatedAt: '2027-02-01T09:00:00.000Z',
};

function normalize(payload: Record<string, unknown>): SubscriptionDisplay {
  return normalizeSubscription(payload);
}

const renderPanel = (sub: SubscriptionDisplay) =>
  renderToStaticMarkup(
    <MemoryRouter>
      <BillingStatusPanel subscription={sub} />
    </MemoryRouter>,
  );

describe('mapping status active/trial/none tanpa id tampil', () => {
  test('active: langganan aktif, tier/period dari BE, tanggal manusiawi, tanpa id', () => {
    const sub = normalize({
      billingEnabled: true,
      gateAllowsAccess: true,
      active: true,
      status: 'active',
      subscription: BASE_ROW,
    });
    expect(sub.status).toBe('active');
    expect(sub.statusLabel).toBe('Langganan aktif');
    expect(sub.tierLabel).toBe('PRO');
    expect(sub.periodLabel).toBe('MONTHLY');
    const markup = renderPanel(sub);
    expect(markup).toContain('Langganan aktif');
    expect(markup).toContain('PRO');
    expect(markup).toContain('MONTHLY');
    for (const forbidden of ['sub_internal_secret', 'organizationId', 'createdById']) {
      expect(markup).not.toContain(forbidden);
    }
  });

  test('trial: masa percobaan tanpa tier/period karangan', () => {
    const sub = normalize({
      billingEnabled: true,
      gateAllowsAccess: true,
      active: false,
      status: 'trial',
      subscription: null,
    });
    expect(sub.statusLabel).toBe('Masa percobaan');
    expect(sub.tierLabel).toBe('Tidak ditentukan');
    expect(sub.periodLabel).toBe('Tidak ditentukan');
    const markup = renderPanel(sub);
    expect(markup).toContain('Masa percobaan');
    expect(markup).not.toContain('PRO');
  });

  test('none: belum ada langganan aktif tanpa paket/periode', () => {
    const sub = normalize({
      billingEnabled: true,
      gateAllowsAccess: false,
      active: false,
      status: 'none',
      subscription: null,
    });
    expect(sub.statusLabel).toBe('Belum ada langganan aktif');
    const markup = renderPanel(sub);
    expect(markup).toContain('Belum ada langganan aktif');
    expect(markup).not.toContain('<dt');
    expect(markup).toContain(GATE_BLOCKED_COPY);
  });
});

describe('copy gate sesuai gateAllowsAccess / billingEnabled', () => {
  test('gateAllowsAccess=false → pesan fitur berbayar belum dapat digunakan', () => {
    const sub = normalize({
      billingEnabled: true,
      gateAllowsAccess: false,
      active: false,
      status: 'none',
      subscription: null,
    });
    expect(gateNoticeFor(sub)).toBe(GATE_BLOCKED_COPY);
    expect(renderPanel(sub)).toContain(GATE_BLOCKED_COPY);
  });

  test('billingEnabled=false (self-host) → teks netral tanpa klaim gratis selamanya', () => {
    const sub = normalize({
      billingEnabled: false,
      gateAllowsAccess: true,
      active: false,
      status: 'none',
      subscription: null,
    });
    expect(gateNoticeFor(sub)).toBe(BILLING_DISABLED_COPY);
    const markup = renderPanel(sub);
    expect(markup).toContain(BILLING_DISABLED_COPY);
    expect(markup).not.toContain('gratis selamanya');
  });

  test('gateAllowsAccess=true & billingEnabled=true → akses tersedia', () => {
    const sub = normalize({
      billingEnabled: true,
      gateAllowsAccess: true,
      active: true,
      status: 'active',
      subscription: BASE_ROW,
    });
    expect(gateNoticeFor(sub)).toBe(GATE_ALLOWED_COPY);
    expect(renderPanel(sub)).toContain(GATE_ALLOWED_COPY);
  });

  test('view tidak membocorkan idinternal', () => {
    const view = toBillingView(
      normalize({
        billingEnabled: true,
        gateAllowsAccess: true,
        active: true,
        status: 'active',
        subscription: BASE_ROW,
      }),
    );
    expect(JSON.stringify(view)).not.toContain('sub_internal_secret');
    expect(view.details.some((d) => d.label === 'Dimulai')).toBe(true);
  });
});

describe('tanpa tombol checkout/upgrade/payment & route terdaftar', () => {
  test('panel informatif saja + tautan kembali ke Pengaturan', () => {
    const markup = renderPanel(
      normalize({
        billingEnabled: true,
        gateAllowsAccess: false,
        active: false,
        status: 'none',
        subscription: null,
      }),
    );
    // Satu-satunya elemen aksi adalah tautan kembali ke Pengaturan.
    expect(markup).not.toContain('<button');
    expect(markup.match(/<a\s/g)?.length ?? 0).toBe(1);
    expect(markup).toContain('href="/settings"');
    for (const forbidden of ['Checkout', 'checkout', 'Upgrade', 'upgrade']) {
      expect(markup).not.toContain(forbidden);
    }
    expect(markup).toContain('Kembali ke Pengaturan');
    expect(markup).toContain('Menambah channel');
    expect(markup).toContain('Menerbitkan postingan');
    expect(markup).toContain('Kampanye');
    expect(GATED_FEATURES.length).toBe(3);
  });

  test('/billing terdaftar di ProtectedLayout & APP_NAV_ITEMS; /billing/lifetime tidak dipasang', async () => {
    const routes = await import('../app/routes');
    const nav = await import('../app/navigation');
    const routeMap = await import('../app/route-map');
    const group = routes.routeObjects.find(
      (route) =>
        isValidElement(route.element) &&
        (route.element.type as { name?: string }).name === 'ProtectedLayout',
    );
    expect((group?.children || []).map((c) => c.path)).toContain('billing');
    expect((group?.children || []).map((c) => c.path)).not.toContain('billing/lifetime');
    expect(nav.APP_NAV_ITEMS.some((item) => item.to === '/billing' && item.label === 'Langganan')).toBe(
      true,
    );
    expect(routeMap.ROUTE_MAP.some((e) => e.routePath === '/billing' && e.area === 'app-utama')).toBe(
      true,
    );
  });
});
