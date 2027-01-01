import { afterEach, describe, expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import { WebhooksSettingsPage } from '../pages/WebhooksSettingsPage';
import { ApiError, CSRF_HEADER_NAME, ORG_HEADER_NAME, setActiveOrgHeader } from './client';
import {
  WEBHOOK_DELIVERY_ACTIVE_COPY,
  WEBHOOK_EVENT_LABELS,
  WEBHOOK_EVENT_OPTIONS,
  buildWebhookPayload,
  mapTestPingError,
  mapWebhookError,
  normalizeWebhooks,
  toTestPingMessage,
  toWebhookDisplay,
  validateWebhookForm,
  validateWebhookUrl,
  webhooksApi,
  type WebhookFormValues,
} from './webhooks';

const originalFetch = globalThis.fetch;
const originalDocument = globalThis.document;
afterEach(() => {
  globalThis.fetch = originalFetch;
  globalThis.document = originalDocument;
  setActiveOrgHeader(null);
});

function stubFetch(body: unknown, status = 200) {
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), init });
    return new Response(JSON.stringify(body), {
      status,
      headers: { 'content-type': 'application/json' },
    });
  }) as unknown as typeof fetch;
  globalThis.document = { cookie: 'csrf_token=token-dummy' } as Document;
  setActiveOrgHeader('org_internal');
  return calls;
}

const VALID_FORM: WebhookFormValues = {
  name: 'Webhook utama',
  url: 'https://contoh.com/webhook',
  events: ['post.published', 'comment.new'],
  selectedChannelIds: ['int_1'],
};

const RAW_WEBHOOK = {
  id: 'wh_secret',
  name: 'Webhook utama',
  url: 'https://contoh.com/webhook',
  events: ['post.published', 'comment.new'],
  integrations: [{ id: 'int_secret', name: 'Instagram Utama', picture: 'pic_secret.png' }],
  organizationId: 'org_secret',
  createdAt: '2027-05-01T09:00:00.000Z',
  updatedAt: '2027-05-02T09:00:00.000Z',
};

describe('mapping tanpa id internal tampil & label event manusiawi', () => {
  test('display membuang id, picture, organizationId; memakai label event Bahasa Indonesia', () => {
    const items = normalizeWebhooks({ webhooks: [RAW_WEBHOOK] });
    expect(items).toHaveLength(1);
    expect(items[0]?.id).toBe('wh_secret');
    const display = toWebhookDisplay(items[0]!);
    expect(display.eventLabels).toEqual(['Postingan terbit', 'Komentar baru']);
    expect(display.channelLabels).toEqual(['Instagram Utama']);
    const serialized = JSON.stringify(display);
    for (const forbidden of [
      'wh_secret',
      'int_secret',
      'org_secret',
      'pic_secret',
      'post.published',
      'comment.new',
      'organizationId',
      'picture',
    ]) {
      expect(serialized).not.toContain(forbidden);
    }
  });

  test('6 event dipetakan ke label manusiawi tanpa kode mentah', () => {
    expect(WEBHOOK_EVENT_OPTIONS).toHaveLength(6);
    expect(WEBHOOK_EVENT_LABELS['post.published']).toBe('Postingan terbit');
    expect(WEBHOOK_EVENT_LABELS['post.failed']).toBe('Postingan gagal');
    expect(WEBHOOK_EVENT_LABELS['comment.new']).toBe('Komentar baru');
    expect(WEBHOOK_EVENT_LABELS['comment.reply']).toBe('Balasan komentar baru');
    expect(WEBHOOK_EVENT_LABELS['analytics.snapshot_complete']).toBe('Data analitik selesai');
    expect(WEBHOOK_EVENT_LABELS['analytics.anomaly_detected']).toBe('Anomali analitik terdeteksi');
    stubFetch({ success: true, data: { webhooks: [], integrations: [] } });
    const markup = renderToStaticMarkup(
      <MemoryRouter>
        <WebhooksSettingsPage />
      </MemoryRouter>,
    );
    for (const code of Object.keys(WEBHOOK_EVENT_LABELS)) {
      expect(markup).not.toContain(code);
    }
    for (const label of Object.values(WEBHOOK_EVENT_LABELS)) {
      expect(markup).toContain(label);
    }
  });
});

describe('body create persis BE & validasi URL client', () => {
  test('POST/PUT membawa events array & integrations [{id}] persis schema BE', () => {
    const body = buildWebhookPayload(VALID_FORM);
    expect(body).toEqual({
      name: 'Webhook utama',
      url: 'https://contoh.com/webhook',
      events: ['post.published', 'comment.new'],
      integrations: [{ id: 'int_1' }],
    });
    expect(buildWebhookPayload({ ...VALID_FORM, selectedChannelIds: [] })).toEqual({
      name: 'Webhook utama',
      url: 'https://contoh.com/webhook',
      events: ['post.published', 'comment.new'],
      integrations: [],
    });
    const { errors } = validateWebhookForm({ ...VALID_FORM, name: '', events: [] });
    expect(errors.name).toContain('wajib');
    expect(errors.events).toContain('minimal satu');
    expect(validateWebhookForm({ ...VALID_FORM, name: 'a'.repeat(201) }).errors.name).toContain('200');
  });

  test('URL berbahaya ditolak client', () => {
    for (const bad of [
      'http://contoh.com/webhook',
      'javascript:alert(1)',
      'https://user:pass@contoh.com/webhook',
      'https://localhost/hook',
      'https://127.0.0.1/hook',
      'https://10.0.0.1/hook',
      'https://192.168.1.1/hook',
      'https://172.16.0.1/hook',
      '',
    ]) {
      expect(validateWebhookUrl(bad)).toBeTruthy();
    }
    expect(validateWebhookUrl('https://contoh.com/webhook')).toBeNull();
  });

  test('POST/PUT /:id/DELETE memakai CSRF & X-Org-Id; update PUT full body', async () => {
    const calls = stubFetch({ success: true, data: {} });
    await webhooksApi.create(buildWebhookPayload(VALID_FORM)!);
    await webhooksApi.update('wh_secret', buildWebhookPayload(VALID_FORM)!);
    await webhooksApi.remove('wh_secret');

    expect(calls.map((c) => c.url)).toEqual([
      '/api/webhooks',
      '/api/webhooks/wh_secret',
      '/api/webhooks/wh_secret',
    ]);
    expect(calls.map((c) => c.init?.method)).toEqual(['POST', 'PUT', 'DELETE']);
    expect(calls[1]?.init?.body).toBe(
      JSON.stringify({
        name: 'Webhook utama',
        url: 'https://contoh.com/webhook',
        events: ['post.published', 'comment.new'],
        integrations: [{ id: 'int_1' }],
      }),
    );
    for (const call of calls) {
      const headers = call.init?.headers as Record<string, string>;
      expect(headers[ORG_HEADER_NAME]).toBe('org_internal');
      expect(headers[CSRF_HEADER_NAME]).toBe('token-dummy');
    }
  });

  test('402/403/400 dipetakan ke pesan manusiawi', () => {
    expect(mapWebhookError(new ApiError('PAYMENT_REQUIRED', 402), 'fallback')).toContain('Langganan');
    expect(mapWebhookError(new ApiError('FORBIDDEN', 403), 'fallback')).toContain('izin');
    expect(mapWebhookError(new ApiError('VALIDATION_ERROR', 400), 'fallback', 'url')).toContain('HTTPS');
  });
});

describe('banner delivery aktif selalu tampil & tanpa istilah internal', () => {
  test('tetap tampil walau fetch gagal; redaksi baru tanpa kode/istilah internal', () => {
    globalThis.fetch = (async () => {
      throw new Error('offline');
    }) as unknown as typeof fetch;
    const markup = renderToStaticMarkup(
      <MemoryRouter>
        <WebhooksSettingsPage />
      </MemoryRouter>,
    );
    expect(markup).toContain(WEBHOOK_DELIVERY_ACTIVE_COPY);
    expect(markup).toContain('Webhook akan dikirim untuk peristiwa postingan dan komentar.');
    expect(markup).toContain('Peristiwa analitik belum dikirim.');
    expect(markup).not.toContain('Pengiriman webhook belum aktif');
    expect(markup).not.toContain('safeFetch');
    expect(markup).not.toContain('test-ping');
  });

  test('test-ping sukses & gagal dipetakan manusiawi tanpa URL/body/code mentah', () => {
    expect(toTestPingMessage({ success: true, status: 200 })).toEqual({
      ok: true,
      message: 'Uji terkirim. Tujuan menjawab 200.',
    });
    const failed = toTestPingMessage({
      success: false,
      status: 502,
      code: 'SSRF_BLOCKED',
    });
    expect(failed.ok).toBe(false);
    expect(failed.message).toContain('502');
    expect(failed.message).not.toContain('SSRF_BLOCKED');
    const unreachable = toTestPingMessage({ success: false, status: 0, code: 'DNS_ERROR' });
    expect(unreachable.message).toContain('Periksa alamat tujuan');
    expect(unreachable.message).not.toContain('DNS_ERROR');
  });

  test('402/403/404 test-ping dipetakan manusiawi', () => {
    expect(mapTestPingError(new ApiError('PAYMENT_REQUIRED', 402), 'fallback')).toContain('Langganan');
    expect(mapTestPingError(new ApiError('FORBIDDEN', 403), 'fallback')).toContain('izin');
    expect(mapTestPingError(new ApiError('NOT_FOUND', 404), 'fallback')).toContain('tidak ditemukan');
    expect(mapTestPingError(new ApiError('VALIDATION_ERROR', 400), 'fallback')).toBe('fallback');
  });

  test('testPing memanggil POST /webhooks/test-ping/:id dengan CSRF & X-Org-Id', async () => {
    const calls = stubFetch(
      { success: true, data: { success: true, status: 200 } },
      200,
    );
    const result = await webhooksApi.testPing('wh_secret');
    expect(calls[0]?.url).toBe('/api/webhooks/test-ping/wh_secret');
    expect(calls[0]?.init?.method).toBe('POST');
    expect(calls[0]?.init?.body).toBeUndefined();
    const headers = calls[0]?.init?.headers as Record<string, string>;
    expect(headers[ORG_HEADER_NAME]).toBe('org_internal');
    expect(headers[CSRF_HEADER_NAME]).toBe('token-dummy');
    expect(result).toEqual({ ok: true, message: 'Uji terkirim. Tujuan menjawab 200.' });
  });

  test('/settings/webhooks terdaftar & ditautkan dari settings', async () => {
    const routes = await import('../app/routes');
    const group = routes.routeObjects.find(
      (route) =>
        route.element &&
        typeof route.element === 'object' &&
        'type' in route.element &&
        (route.element.type as { name?: string }).name === 'ProtectedLayout',
    );
    expect((group?.children || []).map((c) => c.path)).toContain('settings/webhooks');
    const settings = await Bun.file(new URL('../pages/SettingsPage.tsx', import.meta.url)).text();
    expect(settings).toContain('to="/settings/webhooks"');
  });
});
