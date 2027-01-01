import { afterEach, describe, expect, test } from 'bun:test';
import { CSRF_HEADER_NAME, ORG_HEADER_NAME, setActiveOrgHeader } from './client';
import {
  normalizeMembers,
  normalizeProfile,
  normalizeRoles,
  normalizeSubscription,
  settingsApi,
  toMemberDisplay,
  validateProfileForm,
} from './settings';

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
  setActiveOrgHeader('org_internal_id');
  return calls;
}

describe('mapping anggota tanpa id tampil', () => {
  test('toMemberDisplay membuang userId, roleId, pictureId dan status tegas', () => {
    const members = normalizeMembers({
      members: [
        {
          userId: 'user_secret_1',
          email: 'owner@contoh.id',
          name: 'Sari',
          lastName: 'Wijaya',
          roleId: 'role_secret_owner',
          role: 'Pemilik',
          roleKey: 'owner',
          disabled: false,
          activated: true,
          pictureId: 'pic_secret',
          organizationId: 'org_secret',
        },
        {
          userId: 'user_secret_2',
          email: 'viewer@contoh.id',
          role: 'Pelihat',
          roleKey: 'viewer',
          disabled: true,
        },
      ],
    });
    expect(members).toHaveLength(2);
    const active = toMemberDisplay(members[0]!);
    expect(active.displayName).toBe('Sari Wijaya');
    expect(active.roleLabel).toBe('Pemilik');
    expect(active.statusLabel).toBe('Aktif');
    const serialized = JSON.stringify(active);
    expect(serialized).not.toContain('user_secret_1');
    expect(serialized).not.toContain('role_secret_owner');
    expect(serialized).not.toContain('pic_secret');
    expect(serialized).not.toContain('org_secret');
    expect(toMemberDisplay(members[1]!).statusLabel).toBe('Nonaktif');
  });
});

describe('validasi profil per field', () => {
  test('nama wajib & panjang field dibatasi sesuai schema BE', () => {
    expect(
      validateProfileForm({ name: '  ', lastName: '', bio: '', timezone: '', preferredLanguage: '' })
        .errors.name,
    ).toContain('wajib diisi');
    expect(
      validateProfileForm({
        name: 'a'.repeat(129),
        lastName: '',
        bio: '',
        timezone: '',
        preferredLanguage: '',
      }).errors.name,
    ).toContain('128');
    expect(
      validateProfileForm({
        name: 'Sari',
        lastName: '',
        bio: 'b'.repeat(2001),
        timezone: '',
        preferredLanguage: '',
      }).errors.bio,
    ).toContain('2000');
    expect(
      validateProfileForm({
        name: 'Sari',
        lastName: '',
        bio: '',
        timezone: '',
        preferredLanguage: 'x'.repeat(33),
      }).errors.preferredLanguage,
    ).toContain('32');
    expect(
      validateProfileForm({
        name: 'Sari',
        lastName: 'Wijaya',
        bio: 'Bio',
        timezone: 'Asia/Jakarta',
        preferredLanguage: 'id',
      }).payload,
    ).toEqual({
      name: 'Sari',
      lastName: 'Wijaya',
      bio: 'Bio',
      timezone: 'Asia/Jakarta',
      preferredLanguage: 'id',
    });
  });
});

describe('body & path persis BE 4h + header X-Org-Id', () => {
  test('patch profile, add member, patch role, patch status', async () => {
    const calls = stubFetch({ success: true, data: { profile: { name: 'Sari' } } });
    await settingsApi.patchProfile({ name: 'Sari', bio: '' });
    await settingsApi.addMember('org-1', { email: 'baru@contoh.id' });
    await settingsApi.changeRole('org-1', 'user-2', 'role-editor');
    await settingsApi.setDisabled('org-1', 'user-2', true);

    expect(calls.map((c) => c.url)).toEqual([
      '/api/auth/me/profile',
      '/api/organizations/org-1/members',
      '/api/organizations/org-1/members/user-2/role',
      '/api/organizations/org-1/members/user-2/status',
    ]);
    expect(calls.map((c) => c.init?.method)).toEqual(['PATCH', 'POST', 'PATCH', 'PATCH']);
    expect(calls[0]?.init?.body).toBe(JSON.stringify({ name: 'Sari', bio: '' }));
    expect(calls[1]?.init?.body).toBe(JSON.stringify({ email: 'baru@contoh.id' }));
    expect(calls[2]?.init?.body).toBe(JSON.stringify({ roleId: 'role-editor' }));
    expect(calls[3]?.init?.body).toBe(JSON.stringify({ disabled: true }));
    for (const call of calls) {
      const headers = call.init?.headers as Record<string, string>;
      expect(headers[ORG_HEADER_NAME]).toBe('org_internal_id');
      expect(headers[CSRF_HEADER_NAME]).toBe('token-dummy');
    }
  });

  test('normalizer roles & subscription aman untuk tampilan', () => {
    const roles = normalizeRoles({
      roles: [
        {
          id: 'role_secret',
          key: 'owner',
          name: 'Pemilik',
          description: 'Akses penuh',
          isSystem: true,
          permissions: ['settings:manage'],
        },
      ],
    });
    expect(roles[0]?.name).toBe('Pemilik');
    expect(roles[0]?.permissions).toEqual(['settings:manage']);
    expect(roles[0]?.id).toBe('role_secret'); // hanya value select internal, tidak dirender

    const sub = normalizeSubscription({
      active: true,
      status: 'active',
      gateAllowsAccess: true,
      billingEnabled: true,
      subscription: { id: 'sub_secret', tier: 'PRO', period: 'monthly' },
    });
    expect(sub.statusLabel).toBe('Langganan aktif');
    expect(sub.tierLabel).toBe('PRO');
    expect(sub.periodLabel).toBe('monthly');
    expect(JSON.stringify(sub)).not.toContain('sub_secret');
    expect(normalizeProfile({ profile: { name: 'Sari' } }).name).toBe('Sari');
  });
});
