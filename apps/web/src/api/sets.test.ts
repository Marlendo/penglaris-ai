import { afterEach, describe, expect, test } from 'bun:test';
import { CSRF_HEADER_NAME, ORG_HEADER_NAME, setActiveOrgHeader } from './client';
import {
  normalizeSets,
  normalizeTags,
  safeHexColor,
  setsApi,
  TAG_COLOR_PRESETS,
  tagsApi,
  toSetDisplay,
  toTagDisplay,
  validateSetForm,
  validateTagName,
} from './sets';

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

describe('mapping sets & tags tanpa id tampil', () => {
  test('set display membuang id & createdAt, content dipotong manusiawi', () => {
    const sets = normalizeSets({
      sets: [
        {
          id: 'set_secret',
          name: 'Template Peluncuran',
          content: 'Baris satu.\nBaris dua yang cukup panjang '.repeat(6),
          createdAt: '2027-05-01T00:00:00.000Z',
          organizationId: 'org_secret',
        },
        { id: 'x' },
      ],
    });
    expect(sets).toHaveLength(1);
    const view = toSetDisplay(sets[0]!);
    expect(view.name).toBe('Template Peluncuran');
    expect(view.summary.endsWith('…')).toBe(true);
    expect(view.summary).not.toContain('\n');
    expect(JSON.stringify(view)).not.toContain('set_secret');
    expect(JSON.stringify(view)).not.toContain('org_secret');
  });

  test('tag display membuang id & hanya menerima warna hex aman', () => {
    const tags = normalizeTags({
      tags: [
        { id: 'tag_secret', name: 'Prioritas', color: '#2563EB', orgId: 'org_secret' },
        { id: 'tag_2', name: 'Mentah', color: 'red; background:url(evil)' },
      ],
    });
    expect(tags).toHaveLength(2);
    expect(toTagDisplay(tags[0]!)).toEqual({ name: 'Prioritas', color: '#2563EB' });
    expect(toTagDisplay(tags[1]!)).toEqual({ name: 'Mentah', color: null });
    expect(safeHexColor('#abcdef')).toBe('#abcdef');
    expect(safeHexColor('#abc')).toBeNull();
    expect(JSON.stringify(toTagDisplay(tags[0]!))).not.toContain('tag_secret');
    expect(JSON.stringify(toTagDisplay(tags[0]!))).not.toContain('org_secret');
  });
});

describe('validasi per field & body persis BE', () => {
  test('set nama 1..120, content 1..10000; tag nama 1..80', () => {
    expect(validateSetForm({ name: '', content: 'Isi' }).errors.name).toContain('wajib');
    expect(validateSetForm({ name: 'a'.repeat(121), content: 'Isi' }).errors.name).toContain('120');
    expect(validateSetForm({ name: 'Nama', content: '' }).errors.content).toContain('wajib');
    expect(
      validateSetForm({ name: 'Nama', content: 'x'.repeat(10001) }).errors.content,
    ).toContain('10000');
    expect(validateSetForm({ name: 'Nama', content: 'Isi' }).payload).toEqual({
      name: 'Nama',
      content: 'Isi',
    });
    expect(validateTagName('   ')).toContain('wajib');
    expect(validateTagName('a'.repeat(81))).toContain('80');
    expect(validateTagName('Promo')).toBeNull();
  });

  test('POST /sets, PUT /sets berisi id, DELETE /sets/:id', async () => {
    const calls = stubFetch({ success: true, data: { set: { id: 's1' } } }, 201);
    await setsApi.create({ name: 'Set A', content: 'Isi A' });
    await setsApi.update('s1', { name: 'Set A ubah', content: 'Isi B' });
    await setsApi.remove('s1');

    expect(calls.map((c) => c.url)).toEqual(['/api/sets', '/api/sets', '/api/sets/s1']);
    expect(calls.map((c) => c.init?.method)).toEqual(['POST', 'PUT', 'DELETE']);
    expect(calls[0]?.init?.body).toBe(JSON.stringify({ name: 'Set A', content: 'Isi A' }));
    expect(calls[1]?.init?.body).toBe(
      JSON.stringify({ id: 's1', name: 'Set A ubah', content: 'Isi B' }),
    );
    for (const call of calls) {
      const headers = call.init?.headers as Record<string, string>;
      expect(headers[ORG_HEADER_NAME]).toBe('org_internal');
      expect(headers[CSRF_HEADER_NAME]).toBe('token-dummy');
    }
  });

  test('POST /posts/tags memakai color dari preset & DELETE /posts/tags/:id', async () => {
    const calls = stubFetch({ success: true, data: { tag: { id: 't1' } } }, 201);
    const preset = TAG_COLOR_PRESETS[2];
    await tagsApi.create({ name: 'Promo', color: preset });
    await tagsApi.remove('t1');

    expect(calls[0]?.url).toBe('/api/posts/tags');
    expect(calls[0]?.init?.method).toBe('POST');
    expect(calls[0]?.init?.body).toBe(JSON.stringify({ name: 'Promo', color: preset }));
    expect(TAG_COLOR_PRESETS.every((c) => safeHexColor(c) === c)).toBe(true);
    expect(calls[1]?.url).toBe('/api/posts/tags/t1');
    expect(calls[1]?.init?.method).toBe('DELETE');
  });
});
