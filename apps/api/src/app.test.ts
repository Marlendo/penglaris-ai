import { describe, expect, test } from 'bun:test';
import { createApp } from './app';

const app = createApp();

describe('fondasi API', () => {
  test('GET /health mengembalikan envelope sukses + request id', async () => {
    const res = await app.request('/health');
    expect(res.status).toBe(200);
    expect(res.headers.get('X-Request-Id')).toBeTruthy();

    const body = (await res.json()) as Record<string, unknown>;
    expect(body.success).toBe(true);
    expect((body.data as Record<string, unknown>).status).toBe('ok');
    expect(body.requestId).toBe(res.headers.get('X-Request-Id'));
  });

  test('POST /echo menerima data valid', async () => {
    const res = await app.request('/echo', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: 'Halo Penglaris', count: 2 }),
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({
      success: true,
      data: { message: 'Halo Penglaris', count: 2 },
    });
  });

  test('POST /echo menolak field tak dikenal tanpa detail internal', async () => {
    const res = await app.request('/echo', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: 'Halo', internalSecret: 'x' }),
    });
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body).toMatchObject({
      success: false,
      code: 'VALIDATION_ERROR',
      message: 'Data yang dikirim tidak valid. Periksa kembali isian Anda.',
    });
    expect(JSON.stringify(body)).not.toContain('internalSecret');
  });

  test('rute tak dikenal mengembalikan 404 berbahasa pengguna', async () => {
    const res = await app.request('/tidak-ada');
    expect(res.status).toBe(404);
    expect(await res.json()).toMatchObject({ success: false, code: 'NOT_FOUND' });
  });
});
