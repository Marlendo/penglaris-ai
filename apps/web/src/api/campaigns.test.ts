import { afterEach, describe, expect, test } from 'bun:test';
import { CSRF_HEADER_NAME } from './client';
import { campaignApi, normalizeCampaigns, toCampaignDisplay, validateCampaignForm } from './campaigns';
import {
  campaignItemsApi,
  campaignNotesApi,
  normalizeItems,
  normalizeNotes,
  toNoteDisplay,
  validateNoteContent,
} from './campaign-details';

const originalFetch = globalThis.fetch;
const originalDocument = globalThis.document;
afterEach(() => {
  globalThis.fetch = originalFetch;
  globalThis.document = originalDocument;
});

function stubFetch(responseBody: unknown, status = 200) {
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), init });
    return new Response(JSON.stringify(responseBody), {
      status,
      headers: { 'content-type': 'application/json' },
    });
  }) as unknown as typeof fetch;
  globalThis.document = { cookie: 'csrf_token=token-dummy' } as Document;
  return calls;
}

describe('validasi tanggal & body create persis BE 4f', () => {
  test('endDate harus setelah startDate, error per field', () => {
    const invalid = validateCampaignForm({
      name: 'Kampanye A',
      description: '',
      startDate: '2027-05-10',
      endDate: '2027-05-10',
      archived: false,
    });
    expect(invalid.payload).toBeUndefined();
    expect(invalid.errors.endDate).toContain('setelah tanggal mulai');

    const valid = validateCampaignForm({
      name: 'Kampanye A',
      description: 'Ringkasan',
      startDate: '2027-05-10',
      endDate: '2027-05-11',
      archived: false,
    });
    expect(valid.errors).toEqual({});
    expect(valid.payload).toEqual({
      name: 'Kampanye A',
      description: 'Ringkasan',
      startDate: '2027-05-10',
      endDate: '2027-05-11',
      archived: false,
    });
  });

  test('POST /campaigns mengirim strict body tanpa shareToken', async () => {
    const calls = stubFetch({
      success: true,
      data: { campaign: { id: 'c1', name: 'Peluncuran' } },
    }, 201);
    await campaignApi.create({
      name: 'Peluncuran',
      startDate: '2027-05-10',
      endDate: '2027-05-20',
      archived: false,
    });
    expect(calls[0]?.url).toBe('/api/campaigns');
    expect(calls[0]?.init?.method).toBe('POST');
    expect(JSON.parse(String(calls[0]?.init?.body))).toEqual({
      name: 'Peluncuran',
      startDate: '2027-05-10',
      endDate: '2027-05-20',
      archived: false,
    });
    expect(String(calls[0]?.init?.body)).not.toContain('shareToken');
    expect((calls[0]?.init?.headers as Record<string, string>)[CSRF_HEADER_NAME]).toBe('token-dummy');
  });
});

describe('mapping campaign/item/note tanpa shareToken/id tampil', () => {
  test('campaign display membuang id & field internal', () => {
    const list = normalizeCampaigns({
      campaigns: [
        {
          id: 'camp-secret',
          name: 'Peluncuran',
          description: 'Kampanye baru',
          startDate: '2027-05-10',
          endDate: '2027-05-20',
          archived: false,
          shareToken: 'rahasia',
          shareEnabled: true,
          organizationId: 'org-secret',
          createdById: 'user-secret',
        },
      ],
    });
    expect(list).toHaveLength(1);
    const display = toCampaignDisplay(list[0]!);
    expect(display.statusLabel).toBe('Aktif');
    const serialized = JSON.stringify(display);
    expect(serialized).not.toContain('camp-secret');
    expect(serialized).not.toContain('shareToken');
    expect(serialized).not.toContain('rahasia');
    expect(serialized).not.toContain('org-secret');
  });

  test('item & note display membuang id, createdById, mentions, shareToken', () => {
    const items = normalizeItems({
      items: [
        { entityType: 'post', entityId: 'post-secret', createdAt: '2027-05-10T00:00:00Z' },
        { entityType: 'vpn', entityId: 'vpn-secret' },
        { entityType: 'unknown', entityId: 'x' },
      ],
    });
    expect(items.map((i) => i.entityType)).toEqual(['post', 'vpn']);

    const notes = normalizeNotes(
      {
        notes: [
          {
            id: 'note-secret',
            campaignId: 'camp-secret',
            organizationId: 'org-secret',
            createdById: 'user-secret',
            parentId: null,
            content: 'Catatan <b>teks biasa</b>',
            mentions: ['user-mention'],
            pinned: true,
            resolvedAt: '2027-05-10T10:00:00Z',
            createdAt: '2027-05-10T09:00:00Z',
            reactions: [{ emoji: '👍', count: 2, reactedByMe: true }],
          },
        ],
      },
      'user-secret',
    );
    expect(notes).toHaveLength(1);
    expect(notes[0]?.mine).toBe(true);
    const display = toNoteDisplay(notes[0]!);
    expect(display.content).toBe('Catatan <b>teks biasa</b>');
    expect(display.pinned).toBe(true);
    expect(display.resolved).toBe(true);
    const serialized = JSON.stringify(display);
    expect(serialized).not.toContain('note-secret');
    expect(serialized).not.toContain('camp-secret');
    expect(serialized).not.toContain('user-secret');
    expect(serialized).not.toContain('shareToken');
    expect(serialized).not.toContain('user-mention');
    expect(validateNoteContent('   ')).toContain('wajib diisi');
  });

  test('POST item, catatan, pin, resolve, reaction memakai body strict BE', async () => {
    const calls = stubFetch({ success: true, data: { success: true } });
    await campaignItemsApi.add('c1', { entityType: 'post', entityId: 'p1' });
    await campaignItemsApi.remove('c1', 'post', 'p1');
    await campaignNotesApi.create('c1', { content: 'Halo tim' });
    await campaignNotesApi.setPinned('c1', 'n1', true);
    await campaignNotesApi.setResolved('c1', 'n1', true);
    await campaignNotesApi.toggleReaction('c1', 'n1', '👍');

    expect(calls.map((c) => c.url)).toEqual([
      '/api/campaigns/c1/items',
      '/api/campaigns/c1/items/post/p1',
      '/api/campaigns/c1/notes',
      '/api/campaigns/c1/notes/n1/pin',
      '/api/campaigns/c1/notes/n1/resolve',
      '/api/campaigns/c1/notes/n1/reactions',
    ]);
    expect(calls.map((c) => c.init?.method)).toEqual([
      'POST', 'DELETE', 'POST', 'POST', 'POST', 'POST',
    ]);
    expect(calls[0]?.init?.body).toBe(JSON.stringify({ entityType: 'post', entityId: 'p1' }));
    expect(calls[2]?.init?.body).toBe(JSON.stringify({ content: 'Halo tim' }));
    expect(calls[3]?.init?.body).toBe(JSON.stringify({ pinned: true }));
    expect(calls[4]?.init?.body).toBe(JSON.stringify({ resolved: true }));
    expect(calls[5]?.init?.body).toBe(JSON.stringify({ emoji: '👍' }));
  });
});
