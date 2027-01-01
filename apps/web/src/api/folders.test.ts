import { afterEach, describe, expect, test } from 'bun:test';
import { CSRF_HEADER_NAME } from './client';
import {
  buildCreateFolderInput,
  folderApi,
  normalizeFolders,
  validateFolderName,
} from './folders';

const originalFetch = globalThis.fetch;
const originalDocument = globalThis.document;
afterEach(() => {
  globalThis.fetch = originalFetch;
  globalThis.document = originalDocument;
});

describe('folder metadata tanpa id tampil', () => {
  test('normalizeFolders hanya menyimpan label & jumlah untuk tampilan', () => {
    const list = normalizeFolders({
      success: true,
      data: {
        folders: [
          {
            id: 'folder-secret-1',
            organizationId: 'org-secret',
            name: 'Kampanye Maret',
            fileCount: 3,
            childCount: 1,
          },
        ],
      },
    });
    expect(list).toEqual([
      { id: 'folder-secret-1', name: 'Kampanye Maret', fileCount: 3, childCount: 1 },
    ]);
    expect(list[0]?.name).not.toContain('folder-secret');
    expect(normalizeFolders({ success: false, code: 'UNAUTHORIZED' })).toEqual([]);
  });

  test('validasi nama dan body create persis BE', () => {
    expect(validateFolderName('  ')).toContain('wajib diisi');
    expect(validateFolderName('x'.repeat(101))).toContain('100 karakter');
    expect(validateFolderName(' Kampanye ')).toBeNull();
    expect(buildCreateFolderInput(' Kampanye ')).toEqual({ name: 'Kampanye' });
  });
});

describe('folderApi', () => {
  test('create/rename/remove(force) sesuai path dan metode BE', async () => {
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(url), init });
      return new Response(
        JSON.stringify({ success: true, data: { success: true } }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    }) as unknown as typeof fetch;
    globalThis.document = { cookie: 'csrf_token=token-dummy' } as Document;

    await folderApi.create('Kampanye');
    await folderApi.rename('folder-1', 'Kampanye Baru');
    await folderApi.remove('folder-1', false);
    await folderApi.remove('folder-1', true);

    expect(calls.map((c) => c.init?.method)).toEqual(['POST', 'PATCH', 'DELETE', 'DELETE']);
    expect(calls.map((c) => c.url)).toEqual([
      '/api/files/folders',
      '/api/files/folders/folder-1',
      '/api/files/folders/folder-1',
      '/api/files/folders/folder-1?force=true',
    ]);
    expect(calls[0]?.init?.body).toBe(JSON.stringify({ name: 'Kampanye' }));
    expect(calls[1]?.init?.body).toBe(JSON.stringify({ name: 'Kampanye Baru' }));
    for (const call of calls) {
      expect((call.init?.headers as Record<string, string>)[CSRF_HEADER_NAME]).toBe('token-dummy');
    }
  });
});
