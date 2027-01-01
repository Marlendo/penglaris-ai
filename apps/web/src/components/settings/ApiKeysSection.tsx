import { useState } from 'react';
import {
  apiKeysApi,
  clearRevealedKey,
  createRevealedKey,
  mapApiKeysError,
  toApiKeyDisplay,
  validateApiKeyForm,
  type ApiKeyFormErrors,
  type ApiKeyItem,
  type RevealedKey,
} from '../../api/api-keys';
import { Badge } from '../ui/button';
import { EmptyState } from '../ui/empty-state';
import { Button } from '../ui/form/button';
import { PageSkeleton } from '../States';
import { RevealedKeyDialog } from './RevealedKeyDialog';
import { useApiKeysQuery } from '../../hooks/use-shortlink-queries';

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

export function ApiKeysSection() {
  const query = useApiKeysQuery();
  const [name, setName] = useState('');
  const [expiresAt, setExpiresAt] = useState('');
  const [fieldErrors, setFieldErrors] = useState<ApiKeyFormErrors>({});
  const [saving, setSaving] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  // Satu-satunya state yang memegang plaintext kunci; dikosongkan saat dialog ditutup.
  const [revealed, setRevealed] = useState<RevealedKey | null>(null);
  const [confirmAction, setConfirmAction] = useState<
    { type: 'rotate' | 'revoke'; key: ApiKeyItem } | null
  >(null);
  const [busy, setBusy] = useState(false);

  const handleCreate = async () => {
    setActionError(null);
    setSuccess(null);
    const { errors, payload } = validateApiKeyForm({ name, expiresAt });
    setFieldErrors(errors);
    if (!payload) return;
    setSaving(true);
    try {
      const response = await apiKeysApi.create(payload);
      const once = createRevealedKey(response && typeof response === 'object' ? (response as Record<string, unknown>).apiKey : null);
      if (!once) throw new Error('missing plaintext');
      setRevealed(once);
      setName('');
      setExpiresAt('');
      setFieldErrors({});
      setSuccess('Kunci API berhasil dibuat. Salin kunci dari dialog sebelum menutupnya.');
      await query.refetch();
    } catch (err) {
      setActionError(mapApiKeysError(err, 'Kunci API belum dapat dibuat. Coba lagi.'));
    } finally {
      setSaving(false);
    }
  };

  const handleConfirm = async () => {
    if (!confirmAction) return;
    setActionError(null);
    setSuccess(null);
    setBusy(true);
    try {
      if (confirmAction.type === 'revoke') {
        await apiKeysApi.revoke(confirmAction.key.id);
        setSuccess(`Kunci ${confirmAction.key.name} berhasil dicabut.`);
      } else {
        const response = await apiKeysApi.rotate(confirmAction.key.id);
        const once = createRevealedKey(response && typeof response === 'object' ? (response as Record<string, unknown>).apiKey : null);
        if (!once) throw new Error('missing plaintext');
        setRevealed(once);
        setSuccess(`Kunci ${confirmAction.key.name} berhasil diputar. Kunci lama sudah dicabut.`);
      }
      setConfirmAction(null);
      await query.refetch();
    } catch (err) {
      setActionError(mapApiKeysError(err, 'Aksi kunci API belum berhasil. Coba lagi.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section aria-labelledby="bagian-kunci-api" className="space-y-5 pt-6">
      <div>
        <h2 id="bagian-kunci-api" className="text-2xl font-bold tracking-tight text-ink">
          Kunci API
        </h2>
        <p className="mt-1 text-sm leading-6 text-ink-muted">
          Kunci hanya ditampilkan sekali saat dibuat atau diputar. Simpan di tempat aman
          sebelum menutup dialog.
        </p>
      </div>

      {success && (
        <p role="status" className="text-sm font-medium text-positive">
          {success}
        </p>
      )}
      {actionError && <ErrorBox message={actionError} />}
      <RevealedKeyDialog revealed={revealed} onClose={() => setRevealed(clearRevealedKey())} />

      <div className="rounded-xl border border-line bg-panel p-5 shadow-panel">
        <h3 className="text-base font-bold text-ink">Buat kunci baru</h3>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="nama-kunci-api" className="text-sm font-semibold text-ink">
              Nama kunci
            </label>
            <input
              id="nama-kunci-api"
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                setFieldErrors((prev) => ({ ...prev, name: undefined }));
              }}
              aria-invalid={fieldErrors.name ? true : undefined}
              placeholder="Maksimal 100 karakter"
              className="mt-2 h-11 w-full rounded-lg border border-line bg-panel px-3 text-sm text-ink"
            />
            {fieldErrors.name && <p className="mt-1 text-xs text-danger">{fieldErrors.name}</p>}
          </div>
          <div>
            <label htmlFor="kedaluwarsa-kunci-api" className="text-sm font-semibold text-ink">
              Kedaluwarsa (opsional)
            </label>
            <input
              id="kedaluwarsa-kunci-api"
              type="date"
              value={expiresAt}
              onChange={(e) => {
                setExpiresAt(e.target.value);
                setFieldErrors((prev) => ({ ...prev, expiresAt: undefined }));
              }}
              aria-invalid={fieldErrors.expiresAt ? true : undefined}
              className="mt-2 h-11 w-full rounded-lg border border-line bg-panel px-3 text-sm text-ink"
            />
            {fieldErrors.expiresAt && (
              <p className="mt-1 text-xs text-danger">{fieldErrors.expiresAt}</p>
            )}
          </div>
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <Button disabled={saving} loading={saving} onClick={handleCreate}>
            Buat kunci
          </Button>
          {saving && (
            <span role="status" className="text-sm text-ink-muted">
              Sedang membuat…
            </span>
          )}
        </div>
      </div>

      {query.status === 'loading' && <PageSkeleton />}
      {query.status === 'error' && (
        <ErrorBox
          message={query.error?.message || 'Daftar kunci API belum dapat dimuat.'}
          onRetry={query.retry}
        />
      )}
      {query.status === 'empty' && (
        <EmptyState
          title="Belum ada kunci API"
          description="Buat kunci pertama untuk mengakses API organisasi Anda."
        />
      )}
      {query.status === 'ready' && query.data && query.data.length > 0 && (
        <ul className="divide-y divide-line-soft overflow-hidden rounded-xl border border-line-soft bg-panel shadow-panel">
          {query.data.map((item) => {
            const view = toApiKeyDisplay(item);
            return (
              <li
                key={item.id}
                className="flex flex-wrap items-start justify-between gap-4 px-5 py-4"
              >
                <div className="min-w-0 flex-1 space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-sm font-bold text-ink">{view.name}</h3>
                    <Badge>{view.statusLabel}</Badge>
                  </div>
                  <p className="font-mono text-xs text-ink-muted">{view.prefix}…</p>
                  <p className="text-xs leading-5 text-ink-muted">
                    Dibuat {view.createdAtLabel}
                    {view.lastUsedAtLabel ? ` · Terakhir dipakai ${view.lastUsedAtLabel}` : ''}
                    {view.expiresAtLabel ? ` · Berlaku hingga ${view.expiresAtLabel}` : ''}
                  </p>
                </div>
                {item.status !== 'revoked' && (
                  <div className="flex flex-wrap gap-2">
                    <Button
                      secondary
                      disabled={busy}
                      onClick={() => setConfirmAction({ type: 'rotate', key: item })}
                    >
                      Putar kunci
                    </Button>
                    <Button
                      secondary
                      disabled={busy}
                      onClick={() => setConfirmAction({ type: 'revoke', key: item })}
                    >
                      Cabut
                    </Button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {confirmAction && (
        <section
          role="dialog"
          aria-labelledby="konfirmasi-kunci-api"
          className="rounded-xl border border-line bg-panel p-5 shadow-panel"
        >
          <h3 id="konfirmasi-kunci-api" className="text-base font-bold text-ink">
            {confirmAction.type === 'rotate'
              ? `Putar kunci “${confirmAction.key.name}”?`
              : `Cabut kunci “${confirmAction.key.name}”?`}
          </h3>
          <p className="mt-2 text-sm leading-6 text-ink-muted">
            {confirmAction.type === 'rotate'
              ? 'Kunci lama akan dicabut dan kunci baru hanya ditampilkan sekali.'
              : 'Kunci yang dicabut tidak dapat digunakan kembali.'}
          </p>
          <div className="mt-4 flex flex-wrap gap-3">
            <Button
              danger={confirmAction.type === 'revoke'}
              disabled={busy}
              loading={busy}
              onClick={handleConfirm}
            >
              {confirmAction.type === 'rotate' ? 'Ya, putar kunci' : 'Ya, cabut kunci'}
            </Button>
            <Button secondary disabled={busy} onClick={() => setConfirmAction(null)}>
              Batal
            </Button>
          </div>
        </section>
      )}
    </section>
  );
}
