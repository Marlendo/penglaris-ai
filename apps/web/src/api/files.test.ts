import { afterEach, describe, expect, test } from 'bun:test';
import { ApiError, CSRF_HEADER_NAME, mapApiError } from './client';
import {
  FILE_TYPE_LABELS,
  fileApi,
  fileContentUrl,
  fileKind,
  formatFileBytes,
  formatFileDate,
  normalizeFile,
  normalizeFiles,
  toFileDisplay,
  validateUploadFile,
  type FileLimits,
} from './files';

const originalFetch = globalThis.fetch;
const originalDocument = globalThis.document;
afterEach(() => {
  globalThis.fetch = originalFetch;
  globalThis.document = originalDocument;
});

const LIMITS: FileLimits = {
  maxBytes: 25 * 1024 * 1024,
  maxFileSizeMb: 25,
  allowedMimeTypes: ['image/png', 'video/mp4', 'text/plain', 'application/pdf'],
};

describe('mapping metadata file BE 4d tanpa path server', () => {
  test('normalizeFile membuang path/checksum dan toFileDisplay hanya data aman', () => {
    const raw = normalizeFile({
      id: 'file-secret-1',
      name: 'Foto Tim.png',
      type: 'image/png',
      fileSize: 1536,
      folderId: 'folder-secret',
      mimeType: 'image/png',
      checksumSha256: 'abc123',
      path: 'org-id/file-secret-1.png',
      createdAt: '2027-03-01T10:00:00.000Z',
    });
    expect(raw).not.toBeNull();
    const display = toFileDisplay(raw!);
    expect(display.name).toBe('Foto Tim.png');
    expect(display.sizeLabel).toBe('1.5 KB');
    expect(display.typeLabel).toBe('Gambar');
    expect(display.isImage).toBe(true);
    expect(display.contentUrl).toBe('/api/files/file-secret-1/content');
    expect(display.contentUrl).not.toContain('org-id');
    const visibleText = `${display.name} ${display.sizeLabel} ${display.dateLabel} ${display.typeLabel}`;
    expect(visibleText).not.toContain('file-secret-1');
    expect(visibleText).not.toContain('folder-secret');
    expect(visibleText).not.toContain('checksumSha256');
    expect(visibleText).not.toContain('abc123');
    expect(visibleText).not.toContain('org-id');
  });

  test('format ukuran, tanggal, dan label tipe', () => {
    expect(formatFileBytes(0)).toBe('0 B');
    expect(formatFileBytes(512)).toBe('512 B');
    expect(formatFileBytes(1024)).toBe('1 KB');
    expect(formatFileBytes(2.5 * 1024 * 1024)).toBe('2.5 MB');
    expect(formatFileBytes(10 * 1024 * 1024)).toBe('10 MB');
    expect(fileKind('video/mp4')).toBe('video');
    expect(FILE_TYPE_LABELS[fileKind('audio/mpeg')]).toBe('Audio');
    expect(FILE_TYPE_LABELS[fileKind('application/pdf')]).toBe('Dokumen');
    expect(fileContentUrl('a/b')).toBe('/api/files/a%2Fb/content');
    expect(formatFileDate('2027-03-01T10:00:00.000Z')).toContain('2027');
    expect(formatFileDate(undefined)).toBe('Tanggal tidak tersedia');
  });

  test('normalizeFiles menerima envelope {files} dan menolak bentuk rusak', () => {
    const valid = { id: 'f1', name: 'A.txt', type: 'text/plain', fileSize: 12, mimeType: 'text/plain' };
    expect(normalizeFiles({ success: true, data: { files: [valid, { id: 'f2' }] } })).toHaveLength(1);
    expect(normalizeFiles({ files: [valid] })).toHaveLength(1);
    expect(normalizeFiles([valid])).toHaveLength(1);
    expect(normalizeFiles({ success: false, code: 'UNAUTHORIZED' })).toEqual([]);
  });
});

describe('validasi unggah mengikuti GET /files/limits', () => {
  test('menolak ukuran melebihi maxBytes dan mime tidak diizinkan sebelum kirim', () => {
    expect(
      validateUploadFile({ name: 'besar.png', size: LIMITS.maxBytes + 1, type: 'image/png' }, LIMITS),
    ).toContain('melebihi batas');
    expect(
      validateUploadFile({ name: 'script.svg', size: 100, type: 'image/svg+xml' }, LIMITS),
    ).toContain('tidak didukung');
    expect(
      validateUploadFile({ name: 'kosong.txt', size: 0, type: 'text/plain' }, LIMITS),
    ).toContain('kosong');
    expect(
      validateUploadFile({ name: 'aman.png', size: 2048, type: 'image/png' }, LIMITS),
    ).toBeNull();
  });

  test('402 billing dan error validasi dipetakan manusiawi', () => {
    const billing = mapApiError('PAYMENT_REQUIRED', 402);
    expect(billing.message).toContain('Langganan aktif');
    expect(billing.message).not.toContain('PAYMENT_REQUIRED');
    expect(new ApiError('VALIDATION_ERROR', 400).message).not.toContain('VALIDATION_ERROR');
  });
});

describe('fileApi', () => {
  test('list mengirim query strict BE', async () => {
    const urls: string[] = [];
    globalThis.fetch = (async (url: string | URL | Request) => {
      urls.push(String(url));
      return new Response(
        JSON.stringify({ success: true, data: { files: [] } }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    }) as unknown as typeof fetch;

    await fileApi.list({ folderId: 'f-1', search: 'foto', type: 'image', sort: 'name', order: 'asc', page: 2, limit: 18 });
    expect(urls[0]).toBe('/api/files?page=2&limit=18&search=foto&folderId=f-1&type=image&sort=name&order=asc');
  });

  test('upload memakai FormData field file + folderId, CSRF, tanpa Content-Type manual', async () => {
    let captured: { url: string; init?: RequestInit } | undefined;
    globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
      captured = { url: String(url), init };
      return new Response(
        JSON.stringify({
          success: true,
          data: { file: { id: 'f1', name: 'catatan.txt', type: 'text/plain', fileSize: 12 } },
        }),
        { status: 201, headers: { 'content-type': 'application/json' } },
      );
    }) as unknown as typeof fetch;
    globalThis.document = { cookie: 'csrf_token=token-dummy' } as Document;

    const uploaded = await fileApi.upload(
      new File(['halo'], 'catatan.txt', { type: 'text/plain' }),
      'f-1',
    );
    expect(captured?.url).toBe('/api/files');
    expect(captured?.init?.method).toBe('POST');
    expect(captured?.init?.credentials).toBe('include');
    expect((captured?.init?.headers as Record<string, string>)[CSRF_HEADER_NAME]).toBe('token-dummy');
    expect((captured?.init?.headers as Record<string, string>)['Content-Type']).toBeUndefined();
    expect(captured?.init?.body).toBeInstanceOf(FormData);
    const form = captured?.init?.body as FormData;
    expect(form.get('folderId')).toBe('f-1');
    expect((form.get('file') as File).name).toBe('catatan.txt');
    expect(uploaded?.name).toBe('catatan.txt');
  });

  test('patch/delete memakai PATCH/DELETE dengan CSRF', async () => {
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(url), init });
      return new Response(
        JSON.stringify({ success: true, data: { success: true } }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    }) as unknown as typeof fetch;
    globalThis.document = { cookie: 'csrf_token=token-dummy' } as Document;

    await fileApi.patch('f1', { name: 'Baru.txt' });
    await fileApi.remove('f1');
    expect(calls.map((c) => c.init?.method)).toEqual(['PATCH', 'DELETE']);
    expect(calls[0]?.init?.body).toBe(JSON.stringify({ name: 'Baru.txt' }));
    for (const call of calls) {
      expect((call.init?.headers as Record<string, string>)[CSRF_HEADER_NAME]).toBe('token-dummy');
    }
  });
});
