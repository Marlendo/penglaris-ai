import { useEffect, useState } from 'react';
import { FormProvider, useForm, type SubmitHandler } from 'react-hook-form';
import { Link, useLocation } from 'react-router';
import {
  mapSettingsError,
  settingsApi,
  toMemberDisplay,
  validateProfileForm,
  type OrgMember,
  type OrgRole,
  type ProfileFormValues,
} from '../api/settings';
import { Badge, LinkButton } from '../components/ui/button';
import { EmptyState } from '../components/ui/empty-state';
import { Button } from '../components/ui/form/button';
import { Input } from '../components/ui/form/input';
import { PageSkeleton } from '../components/States';
import { ApiKeysSection } from '../components/settings/ApiKeysSection';
import { useMe } from '../auth/AuthProvider';
import { useOrganizations } from '../auth/OrgProvider';
import {
  useMembersQuery,
  useProfileQuery,
  useRolesQuery,
  useSubscriptionQuery,
} from '../hooks/use-settings-queries';

export type SettingsTab = 'profile' | 'team' | 'subscription';

const TABS: Array<{ key: SettingsTab; to: string; label: string }> = [
  { key: 'profile', to: '/settings', label: 'Profil saya' },
  { key: 'team', to: '/settings/team', label: 'Anggota & peran' },
  { key: 'subscription', to: '/settings/subscription', label: 'Langganan' },
];

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function ErrorBox({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div
      role="alert"
      className="flex flex-col items-start gap-2 rounded-lg border border-line bg-danger-tint p-4 text-sm leading-6 text-danger"
    >
      <p>{message}</p>
      {onRetry && (
        <Button secondary onClick={onRetry}>
          Coba lagi
        </Button>
      )}
    </div>
  );
}

function ProfileSection() {
  const { user, markAuthenticated } = useMe();
  const query = useProfileQuery();
  const form = useForm<ProfileFormValues>({
    defaultValues: { name: '', lastName: '', bio: '', timezone: '', preferredLanguage: '' },
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  useEffect(() => {
    if (query.status !== 'ready' && query.status !== 'error') return;
    form.reset({
      name: query.profile?.name || user?.name || '',
      lastName: query.profile?.lastName || '',
      bio: query.profile?.bio || '',
      timezone: query.profile?.timezone || '',
      preferredLanguage: query.profile?.preferredLanguage || '',
    });
  }, [query.status, query.profile, user?.name, form]);

  const onSubmit: SubmitHandler<ProfileFormValues> = async (values) => {
    setError(null);
    setSuccess(null);
    form.clearErrors();
    const { errors, payload } = validateProfileForm(values);
    for (const [field, message] of Object.entries(errors)) {
      if (message) form.setError(field as keyof ProfileFormValues, { message });
    }
    if (!payload) return;

    setSaving(true);
    try {
      const saved = await settingsApi.patchProfile(payload);
      if (saved.name && saved.name !== user?.name) {
        // Satu sumber data shell: AuthProvider.useMe().
        markAuthenticated({ ...user, name: saved.name });
      }
      setSuccess('Profil berhasil disimpan.');
      await query.refetch();
    } catch (err) {
      setError(mapSettingsError(err, 'Profil belum dapat disimpan. Coba lagi.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <section aria-labelledby="bagian-profil" className="space-y-4">
      <div>
        <h2 id="bagian-profil" className="text-2xl font-bold tracking-tight text-ink">
          Profil saya
        </h2>
        <p className="mt-1 text-sm leading-6 text-ink-muted">
          Perbarui nama dan informasi dasar yang tampil di ruang kerja Anda.
        </p>
      </div>

      {query.status === 'loading' && <PageSkeleton />}
      {(query.status === 'ready' || query.status === 'error') && (
        <div className="space-y-4">
          {query.status === 'error' && (
            <ErrorBox
              message={query.error?.message || 'Profil belum dapat dimuat.'}
              onRetry={query.retry}
            />
          )}
          <div className="rounded-xl border border-line bg-panel p-6 shadow-panel">
            <FormProvider {...form}>
              <form noValidate onSubmit={form.handleSubmit(onSubmit)} className="grid gap-4 sm:grid-cols-2">
                <Input name="name" label="Nama depan" placeholder="Nama depan" />
                <Input name="lastName" label="Nama belakang" placeholder="Nama belakang" />
                <Input name="bio" label="Bio" placeholder="Ringkasan singkat" />
                <Input name="timezone" label="Zona waktu" placeholder="Mis. Asia/Jakarta" />
                <Input
                  name="preferredLanguage"
                  label="Bahasa pilihan"
                  placeholder="Mis. id"
                />
                {error && (
                  <div className="sm:col-span-2">
                    <ErrorBox message={error} onRetry={form.handleSubmit(onSubmit)} />
                  </div>
                )}
                {success && (
                  <p role="status" className="text-sm font-medium text-positive sm:col-span-2">
                    {success}
                  </p>
                )}
                <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
                  <Button type="submit" loading={saving} disabled={saving}>
                    Simpan profil
                  </Button>
                  {saving && (
                    <span role="status" className="text-sm text-ink-muted">
                      Sedang menyimpan…
                    </span>
                  )}
                </div>
              </form>
            </FormProvider>
          </div>
        </div>
      )}
    </section>
  );
}

function MembersSection() {
  const { activeOrg } = useOrganizations();
  const orgId = activeOrg?.id;
  const membersQuery = useMembersQuery(orgId);
  const rolesQuery = useRolesQuery();
  const [busy, setBusy] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRoleId, setInviteRoleId] = useState('');
  const [inviteError, setInviteError] = useState<string | null>(null);
  const [confirmRole, setConfirmRole] = useState<{ member: OrgMember; role: OrgRole } | null>(null);
  const [confirmStatus, setConfirmStatus] = useState<{ member: OrgMember; disabled: boolean } | null>(null);
  const [permissionRole, setPermissionRole] = useState<OrgRole | null>(null);
  const [permissionLabels, setPermissionLabels] = useState<string[] | null>(null);
  const [permissionLoading, setPermissionLoading] = useState(false);
  const [permissionError, setPermissionError] = useState<string | null>(null);

  const runAction = async (key: string, action: () => Promise<void>, message?: string) => {
    setActionError(null);
    setActionSuccess(null);
    setBusy(key);
    try {
      await action();
      if (message) setActionSuccess(message);
    } catch (err) {
      setActionError(mapSettingsError(err, 'Perubahan belum berhasil. Coba lagi.'));
    } finally {
      setBusy(null);
    }
  };

  const handleInvite = () => {
    setInviteError(null);
    setActionSuccess(null);
    const email = inviteEmail.trim().toLowerCase();
    if (!EMAIL_PATTERN.test(email)) {
      setInviteError('Masukkan alamat email yang valid.');
      return;
    }
    if (email.length > 255) {
      setInviteError('Alamat email terlalu panjang.');
      return;
    }
    void runAction(
      'invite',
      async () => {
        await settingsApi.addMember(orgId!, {
          email,
          ...(inviteRoleId ? { roleId: inviteRoleId } : {}),
        });
        setInviteEmail('');
        setInviteRoleId('');
        await membersQuery.refetch();
      },
      'Anggota berhasil ditambahkan.',
    );
  };

  const handleChangeRole = (member: OrgMember, role: OrgRole) =>
    runAction(
      'role',
      async () => {
        await settingsApi.changeRole(orgId!, member.userId, role.id);
        setConfirmRole(null);
        await membersQuery.refetch();
      },
      'Peran anggota berhasil diperbarui.',
    );

  const handleSetDisabled = (member: OrgMember, disabled: boolean) =>
    runAction(
      'status',
      async () => {
        await settingsApi.setDisabled(orgId!, member.userId, disabled);
        setConfirmStatus(null);
        await membersQuery.refetch();
      },
      disabled ? 'Anggota berhasil dinonaktifkan.' : 'Anggota berhasil diaktifkan kembali.',
    );

  const handleShowPermissions = async (role: OrgRole) => {
    setPermissionRole(role);
    setPermissionLabels(null);
    setPermissionError(null);
    setPermissionLoading(true);
    try {
      const data = (await settingsApi.getRolePermissions(role.id)) as {
        permissions?: string[];
      };
      setPermissionLabels(
        Array.isArray(data?.permissions)
          ? data.permissions.filter((p): p is string => typeof p === 'string')
          : [],
      );
    } catch (err) {
      setPermissionError(mapSettingsError(err, 'Daftar izin belum dapat dimuat.'));
    } finally {
      setPermissionLoading(false);
    }
  };

  const activeOwnerCount = membersQuery.members.filter(
    (m) => m.roleKey === 'owner' && !m.disabled,
  ).length;

  return (
    <section aria-labelledby="bagian-anggota" className="space-y-5">
      <div>
        <h2 id="bagian-anggota" className="text-2xl font-bold tracking-tight text-ink">
          Anggota & peran
        </h2>
        <p className="mt-1 text-sm leading-6 text-ink-muted">
          Kelola anggota organisasi{' '}
          {activeOrg ? `${activeOrg.name}` : ''} dan lihat katalog peran yang tersedia.
        </p>
      </div>

      {!orgId && (
        <EmptyState
          title="Belum ada organisasi aktif"
          description="Buat atau pilih organisasi terlebih dahulu untuk mengelola anggota."
          action={<LinkButton to="/organizations">Kelola organisasi</LinkButton>}
        />
      )}

      {orgId && (
        <>
          <div className="rounded-xl border border-line bg-panel p-5 shadow-panel">
            <h3 className="text-sm font-bold text-ink">Tambah anggota</h3>
            <p className="mt-1 text-xs leading-5 text-ink-muted">
              Email harus sudah terdaftar di Penglaris AI; pengiriman undangan email belum tersedia.
            </p>
            <div className="mt-3 flex flex-wrap items-end gap-3">
              <div className="min-w-[14rem] flex-1">
                <label htmlFor="email-anggota" className="text-sm font-semibold text-ink">
                  Email
                </label>
                <input
                  id="email-anggota"
                  type="email"
                  value={inviteEmail}
                  onChange={(e) => setInviteEmail(e.target.value)}
                  placeholder="Alamat email"
                  className="mt-2 h-11 w-full rounded-lg border border-line bg-panel px-3 text-sm text-ink"
                />
                {inviteError && <p className="mt-1 text-xs text-danger">{inviteError}</p>}
              </div>
              <div>
                <label htmlFor="peran-anggota" className="text-sm font-semibold text-ink">
                  Peran (opsional)
                </label>
                <select
                  id="peran-anggota"
                  value={inviteRoleId}
                  onChange={(e) => setInviteRoleId(e.target.value)}
                  className="mt-2 h-11 min-w-44 rounded-lg border border-line bg-panel px-3 text-sm text-ink"
                >
                  <option value="">Peran anggota bawaan</option>
                  {rolesQuery.roles.map((role) => (
                    <option key={role.id} value={role.id}>
                      {role.name}
                    </option>
                  ))}
                </select>
              </div>
              <Button disabled={busy !== null} loading={busy === 'invite'} onClick={handleInvite}>
                Tambah anggota
              </Button>
            </div>
          </div>

          {actionError && <ErrorBox message={actionError} />}
          {actionSuccess && (
            <p role="status" className="text-sm font-medium text-positive">
              {actionSuccess}
            </p>
          )}

          {confirmRole && (
            <section
              role="dialog"
              aria-labelledby="konfirmasi-peran"
              className="rounded-xl border border-line bg-panel p-5 shadow-panel"
            >
              <h3 id="konfirmasi-peran" className="text-base font-bold text-ink">
                Ubah peran {toMemberDisplay(confirmRole.member).displayName} menjadi{' '}
                {confirmRole.role.name}?
              </h3>
              <div className="mt-4 flex flex-wrap gap-3">
                <Button
                  disabled={busy !== null}
                  loading={busy === 'role'}
                  onClick={() => handleChangeRole(confirmRole.member, confirmRole.role)}
                >
                  Ya, ubah peran
                </Button>
                <Button secondary disabled={busy !== null} onClick={() => setConfirmRole(null)}>
                  Batal
                </Button>
              </div>
            </section>
          )}

          {confirmStatus && (
            <section
              role="dialog"
              aria-labelledby="konfirmasi-status"
              className="rounded-xl border border-line bg-panel p-5 shadow-panel"
            >
              <h3 id="konfirmasi-status" className="text-base font-bold text-ink">
                {confirmStatus.disabled
                  ? `Nonaktifkan ${toMemberDisplay(confirmStatus.member).displayName}?`
                  : `Aktifkan kembali ${toMemberDisplay(confirmStatus.member).displayName}?`}
              </h3>
              <div className="mt-4 flex flex-wrap gap-3">
                <Button
                  disabled={busy !== null}
                  loading={busy === 'status'}
                  onClick={() => handleSetDisabled(confirmStatus.member, confirmStatus.disabled)}
                >
                  Ya, lanjutkan
                </Button>
                <Button secondary disabled={busy !== null} onClick={() => setConfirmStatus(null)}>
                  Batal
                </Button>
              </div>
            </section>
          )}

          {membersQuery.status === 'loading' && <PageSkeleton />}
          {membersQuery.status === 'error' && (
            <ErrorBox
              message={membersQuery.error?.message || 'Daftar anggota belum dapat dimuat.'}
              onRetry={membersQuery.retry}
            />
          )}
          {membersQuery.status === 'empty' && (
            <EmptyState title="Belum ada anggota" description="Tambahkan anggota pertama organisasi ini." />
          )}
          {membersQuery.status === 'ready' && (
            <ul className="divide-y divide-line-soft overflow-hidden rounded-xl border border-line-soft bg-panel shadow-panel">
              {membersQuery.members.map((member) => {
                const view = toMemberDisplay(member);
                const isLastOwner =
                  member.roleKey === 'owner' && !member.disabled && activeOwnerCount <= 1;
                const selectedRoleId =
                  confirmRole?.member.userId === member.userId
                    ? confirmRole.role.id
                    : member.roleId;
                return (
                  <li
                    key={member.userId}
                    className="flex flex-wrap items-center justify-between gap-4 px-5 py-4"
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-bold text-ink">{view.displayName}</span>
                        <Badge>{view.roleLabel}</Badge>
                        <Badge tone={member.disabled ? 'brand' : 'positive'}>
                          {view.statusLabel}
                        </Badge>
                      </div>
                      {view.displayName !== view.email && (
                        <p className="text-xs text-ink-muted">{view.email}</p>
                      )}
                      {isLastOwner && (
                        <p className="text-xs font-medium text-ink-muted">
                          Pemilik aktif terakhir tidak dapat diturunkan atau dinonaktifkan.
                        </p>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <label className="flex items-center gap-2 text-xs font-semibold text-ink-muted">
                        <span className="sr-only">Peran {view.displayName}</span>
                        <select
                          value={selectedRoleId}
                          disabled={isLastOwner || busy !== null || rolesQuery.status !== 'ready'}
                          onChange={(e) => {
                            const role = rolesQuery.roles.find((r) => r.id === e.target.value);
                            if (role) setConfirmRole({ member, role });
                          }}
                          className="min-h-11 rounded-lg border border-line bg-panel px-2 text-sm text-ink disabled:opacity-60"
                        >
                          {!rolesQuery.roles.some((r) => r.id === member.roleId) && member.roleId && (
                            <option value={member.roleId}>{view.roleLabel}</option>
                          )}
                          {rolesQuery.roles.map((role) => (
                            <option key={role.id} value={role.id}>
                              {role.name}
                            </option>
                          ))}
                        </select>
                      </label>
                      <Button
                        secondary
                        disabled={isLastOwner || busy !== null}
                        onClick={() => setConfirmStatus({ member, disabled: !member.disabled })}
                      >
                        {member.disabled ? 'Aktifkan' : 'Nonaktifkan'}
                      </Button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}

          <div className="rounded-xl border border-line bg-panel p-5 shadow-panel">
            <h3 className="text-sm font-bold text-ink">Katalog peran</h3>
            {rolesQuery.status === 'loading' && (
              <p role="status" className="mt-2 text-sm text-ink-muted">
                Memuat peran…
              </p>
            )}
            {rolesQuery.status === 'error' && (
              <div className="mt-2">
                <ErrorBox
                  message={rolesQuery.error?.message || 'Katalog peran belum dapat dimuat.'}
                  onRetry={rolesQuery.retry}
                />
              </div>
            )}
            {rolesQuery.status === 'empty' && (
              <p className="mt-2 text-sm text-ink-muted">Belum ada peran yang tersedia.</p>
            )}
            {rolesQuery.status === 'ready' && (
              <ul className="mt-3 grid gap-2 sm:grid-cols-2">
                {rolesQuery.roles.map((role) => (
                  <li
                    key={role.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line-soft px-3 py-2"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-ink">{role.name}</p>
                      {role.description && (
                        <p className="text-xs text-ink-muted">{role.description}</p>
                      )}
                    </div>
                    <Button secondary onClick={() => handleShowPermissions(role)}>
                      Lihat izin
                    </Button>
                  </li>
                ))}
              </ul>
            )}
            {permissionRole && (
              <div className="mt-4 rounded-lg border border-line-soft bg-nav p-4">
                <h4 className="text-sm font-bold text-ink">Izin peran {permissionRole.name}</h4>
                {permissionLoading && (
                  <p role="status" className="mt-2 text-sm text-ink-muted">
                    Memuat izin…
                  </p>
                )}
                {permissionError && <div className="mt-2"><ErrorBox message={permissionError} /></div>}
                {permissionLabels && (
                  <p className="mt-2 text-sm leading-6 text-ink-muted">
                    {permissionLabels.length
                      ? permissionLabels.join(', ')
                      : 'Tidak ada izin tercantum untuk peran ini.'}
                  </p>
                )}
              </div>
            )}
          </div>
        </>
      )}
    </section>
  );
}

function SubscriptionSection() {
  const { activeOrg } = useOrganizations();
  const query = useSubscriptionQuery(activeOrg?.id);

  return (
    <section aria-labelledby="bagian-langganan" className="space-y-4">
      <div>
        <h2 id="bagian-langganan" className="text-2xl font-bold tracking-tight text-ink">
          Langganan
        </h2>
        <p className="mt-1 text-sm leading-6 text-ink-muted">
          Status langganan organisasi {activeOrg ? activeOrg.name : ''} saat ini.
        </p>
      </div>

      {!activeOrg?.id && (
        <EmptyState
          title="Belum ada organisasi aktif"
          description="Buat atau pilih organisasi untuk melihat status langganan."
          action={<LinkButton to="/organizations">Kelola organisasi</LinkButton>}
        />
      )}
      {query.status === 'loading' && <PageSkeleton />}
      {query.status === 'error' && (
        <ErrorBox
          message={query.error?.message || 'Status langganan belum dapat dimuat.'}
          onRetry={query.retry}
        />
      )}
      {query.status === 'ready' && query.subscription && (
        <div className="rounded-xl border border-line bg-panel p-6 shadow-panel">
          <div className="flex flex-wrap items-center gap-3">
            <Badge tone={query.subscription.active ? 'positive' : 'brand'}>
              {query.subscription.statusLabel}
            </Badge>
            <span className="text-sm font-semibold text-ink">{query.subscription.accessLabel}</span>
          </div>
          <dl className="mt-5 grid gap-4 sm:grid-cols-3">
            <div>
              <dt className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
                Paket
              </dt>
              <dd className="mt-1 text-sm font-bold text-ink">{query.subscription.tierLabel}</dd>
            </div>
            <div>
              <dt className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
                Periode
              </dt>
              <dd className="mt-1 text-sm font-bold text-ink">{query.subscription.periodLabel}</dd>
            </div>
            <div>
              <dt className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
                Status akses
              </dt>
              <dd className="mt-1 text-sm font-bold text-ink">{query.subscription.accessLabel}</dd>
            </div>
          </dl>
          <p className="mt-5 text-xs leading-5 text-ink-muted">
            Panel ini hanya menampilkan status. Pengelolaan pembayaran atau perubahan paket belum
            tersedia di halaman ini.
          </p>
        </div>
      )}
    </section>
  );
}

/** Satu halaman settings dengan tab sesuai route-map (/settings, /settings/team, /settings/subscription). */
export function SettingsPage({ initialTab = 'profile' }: { initialTab?: SettingsTab }) {
  const location = useLocation();

  // Hub developer menautkan ke /settings#bagian-kunci-api (tab profil).
  useEffect(() => {
    if (location.hash !== '#bagian-kunci-api') return;
    document.getElementById('bagian-kunci-api')?.scrollIntoView({ block: 'start' });
  }, [location.hash]);

  return (
    <div className="space-y-7">
      <header className="space-y-3 border-b border-line-soft pb-6">
        <p className="text-xs font-bold uppercase tracking-[0.14em] text-brand-ink">
          Pengaturan
        </p>
        <h1 className="text-3xl font-bold tracking-tight text-ink sm:text-4xl">
          Pengaturan akun & organisasi
        </h1>
      </header>

      <nav aria-label="Bagian pengaturan" className="flex flex-wrap gap-2">
        {TABS.map((tab) => (
          <Link
            key={tab.key}
            to={tab.to}
            aria-current={tab.key === initialTab ? 'page' : undefined}
            className={[
              'inline-flex min-h-11 items-center rounded-lg px-4 text-sm font-semibold transition-colors',
              tab.key === initialTab
                ? 'bg-brand-tint text-brand-ink'
                : 'border border-line bg-panel text-ink-muted hover:bg-hover hover:text-ink',
            ].join(' ')}
          >
            {tab.label}
          </Link>
        ))}
        <Link
          to="/settings/content/sets"
          className="inline-flex min-h-11 items-center rounded-lg border border-line bg-panel px-4 text-sm font-semibold text-ink-muted hover:bg-hover hover:text-ink"
        >
          Set postingan & tag
        </Link>
        <Link
          to="/settings/ai"
          className="inline-flex min-h-11 items-center rounded-lg border border-line bg-panel px-4 text-sm font-semibold text-ink-muted hover:bg-hover hover:text-ink"
        >
          Pengaturan AI
        </Link>
        <Link
          to="/settings/shortlinks"
          className="inline-flex min-h-11 items-center rounded-lg border border-line bg-panel px-4 text-sm font-semibold text-ink-muted hover:bg-hover hover:text-ink"
        >
          Tautan pendek
        </Link>
        <Link
          to="/settings/autopost"
          className="inline-flex min-h-11 items-center rounded-lg border border-line bg-panel px-4 text-sm font-semibold text-ink-muted hover:bg-hover hover:text-ink"
        >
          Otomatisasi feed
        </Link>
        <Link
          to="/settings/webhooks"
          className="inline-flex min-h-11 items-center rounded-lg border border-line bg-panel px-4 text-sm font-semibold text-ink-muted hover:bg-hover hover:text-ink"
        >
          Webhook
        </Link>
        <Link
          to="/settings/storage"
          className="inline-flex min-h-11 items-center rounded-lg border border-line bg-panel px-4 text-sm font-semibold text-ink-muted hover:bg-hover hover:text-ink"
        >
          Penyimpanan
        </Link>
        <Link
          to="/settings/comms"
          className="inline-flex min-h-11 items-center rounded-lg border border-line bg-panel px-4 text-sm font-semibold text-ink-muted hover:bg-hover hover:text-ink"
        >
          Penghubung pesan
        </Link>
        <Link
          to="/settings/vpn"
          className="inline-flex min-h-11 items-center rounded-lg border border-line bg-panel px-4 text-sm font-semibold text-ink-muted hover:bg-hover hover:text-ink"
        >
          VPN
        </Link>
        <Link
          to="/settings/content/content-packs"
          className="inline-flex min-h-11 items-center rounded-lg border border-line bg-panel px-4 text-sm font-semibold text-ink-muted hover:bg-hover hover:text-ink"
        >
          Paket konten
        </Link>
        <Link
          to="/settings/ai/model-defaults"
          className="inline-flex min-h-11 items-center rounded-lg border border-line bg-panel px-4 text-sm font-semibold text-ink-muted hover:bg-hover hover:text-ink"
        >
          Default model AI
        </Link>
        <Link
          to="/settings/content/media-defaults"
          className="inline-flex min-h-11 items-center rounded-lg border border-line bg-panel px-4 text-sm font-semibold text-ink-muted hover:bg-hover hover:text-ink"
        >
          Default media AI
        </Link>
        <Link
          to="/settings/content/signatures"
          className="inline-flex min-h-11 items-center rounded-lg border border-line bg-panel px-4 text-sm font-semibold text-ink-muted hover:bg-hover hover:text-ink"
        >
          Tanda tangan
        </Link>
        <Link
          to="/settings/content/ai-media"
          className="inline-flex min-h-11 items-center rounded-lg border border-line bg-panel px-4 text-sm font-semibold text-ink-muted hover:bg-hover hover:text-ink"
        >
          Penyedia media AI
        </Link>
        <Link
          to="/settings/storage/audit"
          className="inline-flex min-h-11 items-center rounded-lg border border-line bg-panel px-4 text-sm font-semibold text-ink-muted hover:bg-hover hover:text-ink"
        >
          Catatan aktivitas penyimpanan
        </Link>
        <Link
          to="/settings/broadcast"
          className="inline-flex min-h-11 items-center rounded-lg border border-line bg-panel px-4 text-sm font-semibold text-ink-muted hover:bg-hover hover:text-ink"
        >
          Broadcast pengumuman
        </Link>
        <Link
          to="/settings/developers"
          className="inline-flex min-h-11 items-center rounded-lg border border-line bg-panel px-4 text-sm font-semibold text-ink-muted hover:bg-hover hover:text-ink"
        >
          Pengembang
        </Link>
        <Link
          to="/settings/data"
          className="inline-flex min-h-11 items-center rounded-lg border border-line bg-panel px-4 text-sm font-semibold text-ink-muted hover:bg-hover hover:text-ink"
        >
          Data organisasi
        </Link>
      </nav>

      {initialTab === 'profile' && (
        <>
          <ProfileSection />
          <ApiKeysSection />
          <section aria-labelledby="bagian-izin-akun" className="space-y-3 rounded-xl border border-line bg-panel p-6 shadow-panel">
            <h2 id="bagian-izin-akun" className="text-2xl font-bold tracking-tight text-ink">
              Aplikasi yang disetujui
            </h2>
            <p className="text-sm leading-6 text-ink-muted">
              Izin aplikasi dan federasi milik akun Anda, berlaku lintas organisasi.
            </p>
            <LinkButton to="/settings/approved-apps" variant="secondary">
              Kelola akses aplikasi
            </LinkButton>
          </section>
        </>
      )}
      {initialTab === 'team' && <MembersSection />}
      {initialTab === 'subscription' && <SubscriptionSection />}
    </div>
  );
}
