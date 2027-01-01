import { useState, type FormEvent } from 'react';
import { LinkButton } from '../components/ui/button';
import { EmptyState } from '../components/ui/empty-state';
import { Button } from '../components/ui/form/button';
import { PageSkeleton } from '../components/States';
import { Badge } from '../components/ui/button';
import {
  EMPTY_WEBHOOK_FORM,
  WEBHOOK_DELIVERY_ACTIVE_COPY,
  WEBHOOK_EVENT_OPTIONS,
  WEBHOOK_NAME_MAX,
  WEBHOOK_URL_MAX,
  buildWebhookPayload,
  mapTestPingError,
  mapWebhookError,
  toWebhookDisplay,
  toWebhookForm,
  validateWebhookForm,
  webhooksApi,
  type TestPingMessage,
  type WebhookFieldErrors,
  type WebhookFormValues,
  type WebhookItem,
} from '../api/webhooks';
import { useWebhooksQuery } from '../hooks/use-webhooks-query';
import { useIntegrationQuery } from '../hooks/use-integration-query';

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

export function WebhooksSettingsPage() {
  const query = useWebhooksQuery();
  const channels = useIntegrationQuery();

  const [form, setForm] = useState<WebhookFormValues>(EMPTY_WEBHOOK_FORM);
  const [errors, setErrors] = useState<WebhookFieldErrors>({});
  const [editing, setEditing] = useState<WebhookItem | null>(null);
  const [saving, setSaving] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<WebhookItem | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [testingIds, setTestingIds] = useState<Record<string, boolean>>({});
  const [testResults, setTestResults] = useState<Record<string, TestPingMessage>>({});

  const startEdit = (item: WebhookItem) => {
    setEditing(item);
    setForm(toWebhookForm(item));
    setErrors({});
    setActionError(null);
    setSuccess(null);
  };

  const cancelForm = () => {
    setEditing(null);
    setForm(EMPTY_WEBHOOK_FORM);
    setErrors({});
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setActionError(null);
    setSuccess(null);
    const { errors: fieldErrors, payload } = validateWebhookForm(form);
    setErrors(fieldErrors);
    if (!payload) return;
    const body = buildWebhookPayload(form);
    if (!body) return;

    setSaving(true);
    try {
      if (editing) {
        await webhooksApi.update(editing.id, body);
        setSuccess('Pengaturan webhook berhasil diperbarui.');
      } else {
        await webhooksApi.create(body);
        setSuccess('Webhook berhasil disimpan.');
      }
      cancelForm();
      await query.refetch();
    } catch (err) {
      const message = mapWebhookError(
        err,
        'Webhook belum dapat disimpan. Coba lagi.',
        'url',
      );
      if (err instanceof Error && 'status' in err && (err as { status?: number }).status === 400) {
        setErrors((prev) => ({ ...prev, url: message }));
      } else {
        setActionError(message);
      }
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!confirmDelete) return;
    setActionError(null);
    setSuccess(null);
    setDeleting(true);
    try {
      await webhooksApi.remove(confirmDelete.id);
      if (editing?.id === confirmDelete.id) cancelForm();
      setConfirmDelete(null);
      setSuccess(`Webhook ${confirmDelete.name} berhasil dihapus.`);
      await query.refetch();
    } catch (err) {
      setActionError(mapWebhookError(err, 'Webhook belum dapat dihapus. Coba lagi.'));
      setConfirmDelete(null);
    } finally {
      setDeleting(false);
    }
  };

  const handleTestPing = async (item: WebhookItem) => {
    setTestingIds((prev) => ({ ...prev, [item.id]: true }));
    setTestResults((prev) => {
      const next = { ...prev };
      delete next[item.id];
      return next;
    });
    try {
      const result = await webhooksApi.testPing(item.id);
      setTestResults((prev) => ({ ...prev, [item.id]: result }));
    } catch (err) {
      setTestResults((prev) => ({
        ...prev,
        [item.id]: {
          ok: false,
          message: mapTestPingError(err, 'Uji webhook belum dapat dijalankan. Coba lagi.'),
        },
      }));
    } finally {
      setTestingIds((prev) => {
        const next = { ...prev };
        delete next[item.id];
        return next;
      });
    }
  };

  const focusForm = () => {
    document.getElementById('nama-webhook')?.focus();
  };

  return (
    <div className="space-y-8">
      <header className="flex flex-wrap items-start justify-between gap-4 border-b border-line-soft pb-6">
        <div className="min-w-0 space-y-2">
          <p className="text-xs font-bold uppercase tracking-[0.14em] text-brand-ink">
            Pengaturan
          </p>
          <h1 className="text-3xl font-bold tracking-tight text-ink sm:text-4xl">Webhook</h1>
          <p className="max-w-2xl text-sm leading-6 text-ink-muted">
            Simpan alamat tujuan dan peristiwa yang ingin dipantau organisasi Anda.
          </p>
        </div>
        <Badge>Pengaturan</Badge>
      </header>

      <div
        role="note"
        className="rounded-xl border border-line bg-brand-tint p-4 text-sm leading-6 text-brand-ink sm:p-5"
      >
        {WEBHOOK_DELIVERY_ACTIVE_COPY}
      </div>

      {success && (
        <p role="status" className="text-sm font-medium text-positive">
          {success}
        </p>
      )}
      {actionError && <ErrorBox message={actionError} />}

      <form
        noValidate
        onSubmit={handleSubmit}
        className="space-y-5 rounded-xl border border-line bg-panel p-5 shadow-panel sm:p-6"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-xl font-bold tracking-tight text-ink">
            {editing ? `Ubah: ${editing.name}` : 'Tambah webhook'}
          </h2>
          {editing && (
            <Button type="button" secondary onClick={cancelForm} disabled={saving}>
              Batal ubah
            </Button>
          )}
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="nama-webhook" className="text-sm font-semibold text-ink">
              Nama webhook
            </label>
            <input
              id="nama-webhook"
              value={form.name}
              onChange={(e) => {
                setForm((prev) => ({ ...prev, name: e.target.value }));
                setErrors((prev) => ({ ...prev, name: undefined }));
              }}
              aria-invalid={errors.name ? true : undefined}
              placeholder={`Maksimal ${WEBHOOK_NAME_MAX} karakter`}
              className="mt-2 h-11 w-full rounded-lg border border-line bg-panel px-3 text-sm text-ink"
            />
            {errors.name && <p className="mt-1 text-xs text-danger">{errors.name}</p>}
          </div>
          <div>
            <label htmlFor="url-webhook" className="text-sm font-semibold text-ink">
              Alamat tujuan
            </label>
            <input
              id="url-webhook"
              type="url"
              value={form.url}
              onChange={(e) => {
                setForm((prev) => ({ ...prev, url: e.target.value }));
                setErrors((prev) => ({ ...prev, url: undefined }));
              }}
              aria-invalid={errors.url ? true : undefined}
              placeholder="https://contoh.com/webhook"
              className="mt-2 h-11 w-full rounded-lg border border-line bg-panel px-3 text-sm text-ink"
            />
            {errors.url ? (
              <p className="mt-1 text-xs text-danger">{errors.url}</p>
            ) : (
              <p className="mt-1 text-xs text-ink-muted">
                HTTPS publik, maksimal {WEBHOOK_URL_MAX} karakter, tanpa kredensial.
              </p>
            )}
          </div>
        </div>

        <fieldset className="space-y-2">
          <legend className="text-sm font-semibold text-ink">Peristiwa yang dipantau</legend>
          <p className="text-xs text-ink-muted">
            Peristiwa postingan dan komentar akan dikirim ke alamat tujuan yang disimpan.
          </p>
          <div className="grid gap-2 sm:grid-cols-2">
            {WEBHOOK_EVENT_OPTIONS.map(({ event, label }) => (
              <label
                key={event}
                className="flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border border-line bg-canvas px-3 text-sm text-ink"
              >
                <input
                  type="checkbox"
                  checked={form.events.includes(event)}
                  onChange={(e) => {
                    const next = e.target.checked
                      ? [...form.events, event]
                      : form.events.filter((v) => v !== event);
                    setForm((prev) => ({ ...prev, events: next }));
                    setErrors((prev) => ({ ...prev, events: undefined }));
                  }}
                />
                <span>{label}</span>
              </label>
            ))}
          </div>
          {errors.events && <p className="text-xs text-danger">{errors.events}</p>}
        </fieldset>

        <fieldset className="space-y-2">
          <legend className="text-sm font-semibold text-ink">Channel terkait (opsional)</legend>
          {channels.status === 'loading' && (
            <div role="status" className="h-10 w-full max-w-xs animate-pulse rounded bg-soft" />
          )}
          {channels.status === 'error' && (
            <ErrorBox
              message={channels.error?.message || 'Daftar channel belum dapat dimuat.'}
              onRetry={channels.retry}
            />
          )}
          {channels.status === 'empty' && (
            <div className="space-y-2 rounded-lg border border-line bg-soft p-4 text-sm text-ink-muted">
              <p>Belum ada channel pada organisasi ini.</p>
              <LinkButton to="/settings/channels" variant="secondary">
                Kelola channel
              </LinkButton>
            </div>
          )}
          {channels.status === 'ready' && (
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {channels.channels.map((channel) => (
                <label
                  key={channel.id}
                  className="flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border border-line bg-canvas px-3 text-sm text-ink"
                >
                  <input
                    type="checkbox"
                    checked={form.selectedChannelIds.includes(channel.id)}
                    onChange={(e) => {
                      const next = e.target.checked
                        ? [...form.selectedChannelIds, channel.id]
                        : form.selectedChannelIds.filter((id) => id !== channel.id);
                      setForm((prev) => ({ ...prev, selectedChannelIds: next }));
                      setErrors((prev) => ({ ...prev, channels: undefined }));
                    }}
                  />
                  <span className="font-medium">{channel.label}</span>
                </label>
              ))}
            </div>
          )}
          {errors.channels && <p className="text-xs text-danger">{errors.channels}</p>}
        </fieldset>

        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" disabled={saving} loading={saving}>
            {editing ? 'Simpan perubahan' : 'Simpan webhook'}
          </Button>
          {saving && (
            <span role="status" className="text-sm text-ink-muted">
              Sedang menyimpan…
            </span>
          )}
          <LinkButton to="/settings" variant="secondary">
            Kembali ke Pengaturan
          </LinkButton>
        </div>
      </form>

      <section aria-labelledby="daftar-webhook" className="space-y-4">
        <h2 id="daftar-webhook" className="text-2xl font-bold tracking-tight text-ink">
          Daftar webhook
        </h2>
        {query.status === 'loading' && <PageSkeleton />}
        {query.status === 'error' && (
          <ErrorBox
            message={mapWebhookError(query.error, 'Daftar webhook belum dapat dimuat.')}
            onRetry={query.retry}
          />
        )}
        {query.status === 'empty' && (
          <EmptyState
            title="Belum ada webhook"
            description="Simpan webhook pertama untuk organisasi ini."
            action={<Button onClick={focusForm}>Tambah webhook</Button>}
          />
        )}
        {query.status === 'ready' && (
          <ul className="divide-y divide-line-soft overflow-hidden rounded-xl border border-line-soft bg-panel shadow-panel">
            {query.items.map((item) => {
              const view = toWebhookDisplay(item);
              return (
                <li
                  key={item.id}
                  className="flex flex-wrap items-start justify-between gap-4 px-5 py-4"
                >
                  <div className="min-w-0 flex-1 space-y-2">
                    <h3 className="text-sm font-bold text-ink">{view.name}</h3>
                    <p className="break-all text-xs text-ink-muted">{view.url}</p>
                    <p className="text-xs leading-5 text-ink-muted">
                      Peristiwa: {view.eventLabels.join(', ')}
                    </p>
                    <p className="text-xs leading-5 text-ink-muted">
                      Channel: {view.channelLabels.length ? view.channelLabels.join(', ') : 'Tidak ada'}
                    </p>
                    <p className="text-xs text-ink-muted">Dibuat {view.createdAtLabel}</p>
                    {testResults[item.id] && (
                      <p
                        role={testResults[item.id]?.ok ? 'status' : 'alert'}
                        className={`text-xs font-semibold ${testResults[item.id]?.ok ? 'text-positive' : 'text-danger'}`}
                      >
                        {testResults[item.id]?.message}
                      </p>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      secondary
                      disabled={Boolean(testingIds[item.id])}
                      loading={Boolean(testingIds[item.id])}
                      onClick={() => void handleTestPing(item)}
                    >
                      {testingIds[item.id] ? 'Mengirim uji…' : 'Kirim uji'}
                    </Button>
                    <Button secondary onClick={() => startEdit(item)}>Ubah</Button>
                    <Button secondary onClick={() => setConfirmDelete(item)}>Hapus</Button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {confirmDelete && (
        <section
          role="dialog"
          aria-labelledby="konfirmasi-hapus-webhook"
          className="rounded-xl border border-line bg-panel p-5 shadow-panel"
        >
          <h3 id="konfirmasi-hapus-webhook" className="text-base font-bold text-ink">
            Hapus “{confirmDelete.name}”?
          </h3>
          <p className="mt-2 text-sm leading-6 text-ink-muted">
            Webhook akan dihapus dari daftar organisasi.
          </p>
          <div className="mt-4 flex flex-wrap gap-3">
            <Button danger disabled={deleting} loading={deleting} onClick={handleDelete}>
              Ya, hapus
            </Button>
            <Button secondary disabled={deleting} onClick={() => setConfirmDelete(null)}>
              Batal
            </Button>
          </div>
        </section>
      )}
    </div>
  );
}
