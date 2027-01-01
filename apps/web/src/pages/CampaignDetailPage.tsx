import { useState } from 'react';
import { FormProvider, useForm, type SubmitHandler } from 'react-hook-form';
import { useNavigate, useParams } from 'react-router';
import { ApiError } from '../api/client';
import { campaignApi, toCampaignDisplay, validateCampaignForm, type CampaignFormValues } from '../api/campaigns';
import {
  campaignItemsApi,
  campaignNotesApi,
  ENTITY_LABELS,
  NOTE_REACTION_EMOJIS,
  toNoteDisplay,
  validateNoteContent,
  type CampaignItem,
  type CampaignNote,
  type EntitySlug,
} from '../api/campaign-details';
import { toPostDisplay } from '../api/posts';
import { Badge, LinkButton } from '../components/ui/button';
import { EmptyState } from '../components/ui/empty-state';
import { Button } from '../components/ui/form/button';
import { Input } from '../components/ui/form/input';
import { PageSkeleton } from '../components/States';
import { useMe } from '../auth/AuthProvider';
import {
  useCampaignItemsQuery,
  useCampaignNotesQuery,
  useCampaignPostsQuery,
  useCampaignQuery,
} from '../hooks/use-campaign-queries';

function asMessage(err: unknown, fallback: string): string {
  return err instanceof ApiError ? err.message : fallback;
}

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

export function CampaignDetailPage() {
  const { id = '' } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { user } = useMe();
  const campaignQuery = useCampaignQuery(id);
  const itemsQuery = useCampaignItemsQuery(id);
  const notesQuery = useCampaignNotesQuery(id, user?.id);
  const postsQuery = useCampaignPostsQuery();

  const [editOpen, setEditOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);
  const [selectedPostId, setSelectedPostId] = useState('');
  const [noteText, setNoteText] = useState('');
  const [replyTo, setReplyTo] = useState<string | null>(null);
  const [replyText, setReplyText] = useState('');
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [editingText, setEditingText] = useState('');

  const editForm = useForm<CampaignFormValues>({
    defaultValues: { name: '', description: '', startDate: '', endDate: '', archived: false },
  });

  const runAction = async (
    key: string,
    action: () => Promise<void>,
    successMessage?: string,
  ) => {
    setActionError(null);
    setActionSuccess(null);
    setBusy(key);
    try {
      await action();
      if (successMessage) setActionSuccess(successMessage);
    } catch (err) {
      setActionError(asMessage(err, 'Tindakan belum berhasil. Coba lagi.'));
    } finally {
      setBusy(null);
    }
  };

  const handleSaveCampaign: SubmitHandler<CampaignFormValues> = (values) =>
    runAction(
      'campaign',
      async () => {
        editForm.clearErrors();
        const { errors, payload } = validateCampaignForm(values);
        for (const [field, message] of Object.entries(errors)) {
          if (message) editForm.setError(field as keyof CampaignFormValues, { message });
        }
        if (!payload) return;
        await campaignApi.patch(id, payload);
        await campaignQuery.refetch();
        setEditOpen(false);
      },
      'Perubahan kampanye berhasil disimpan.',
    );

  const handleDeleteCampaign = () =>
    runAction('delete-campaign', async () => {
      await campaignApi.remove(id);
      navigate('/campaigns', { replace: true });
    });

  const handleAddPost = () =>
    runAction(
      'add-post',
      async () => {
        if (!selectedPostId) return;
        await campaignItemsApi.add(id, { entityType: 'post', entityId: selectedPostId });
        setSelectedPostId('');
        await itemsQuery.refetch();
      },
      'Postingan berhasil ditambahkan ke kampanye.',
    );

  const handleRemoveItem = (item: CampaignItem) =>
    runAction('item', async () => {
      await campaignItemsApi.remove(id, item.entityType, item.entityId);
      await itemsQuery.refetch();
    });

  const handleCreateNote = () =>
    runAction(
      'create-note',
      async () => {
        const error = validateNoteContent(noteText);
        if (error) {
          setActionError(error);
          return;
        }
        await campaignNotesApi.create(id, { content: noteText.trim() });
        setNoteText('');
        await notesQuery.refetch();
      },
      'Catatan berhasil ditambahkan.',
    );

  const handleReply = (parentId: string) =>
    runAction(
      `reply-${parentId}`,
      async () => {
        const error = validateNoteContent(replyText);
        if (error) {
          setActionError(error);
          return;
        }
        await campaignNotesApi.create(id, { content: replyText.trim(), parentId });
        setReplyText('');
        setReplyTo(null);
        await notesQuery.refetch();
      },
      'Balasan berhasil ditambahkan.',
    );

  const handlePin = (note: CampaignNote) =>
    runAction('pin', async () => {
      await campaignNotesApi.setPinned(id, note.id, !note.pinned);
      await notesQuery.refetch();
    });

  const handleResolve = (note: CampaignNote) =>
    runAction('resolve', async () => {
      await campaignNotesApi.setResolved(id, note.id, !note.resolved);
      await notesQuery.refetch();
    });

  const handleReaction = (note: CampaignNote, emoji: string) =>
    runAction('reaction', async () => {
      await campaignNotesApi.toggleReaction(id, note.id, emoji);
      await notesQuery.refetch();
    });

  const handleEditNote = (note: CampaignNote) =>
    runAction(
      `edit-note-${note.id}`,
      async () => {
        const error = validateNoteContent(editingText);
        if (error) {
          setActionError(error);
          return;
        }
        await campaignNotesApi.edit(id, note.id, editingText.trim());
        setEditingNoteId(null);
        setEditingText('');
        await notesQuery.refetch();
      },
      'Catatan berhasil diperbarui.',
    );

  const handleDeleteNote = (note: CampaignNote) =>
    runAction('delete-note', async () => {
      await campaignNotesApi.remove(id, note.id);
      await notesQuery.refetch();
    });

  if (campaignQuery.status === 'loading') return <PageSkeleton />;
  if (campaignQuery.status === 'error' || !campaignQuery.campaign) {
    return (
      <section role="alert" className="rounded-xl border border-line bg-panel p-6 shadow-panel sm:p-8">
        <div className="flex flex-col items-start gap-3">
          <Badge>Kampanye belum termuat</Badge>
          <h1 className="text-2xl font-bold text-ink">Kampanye tidak tersedia</h1>
          <p className="max-w-xl text-sm leading-6 text-ink-muted">
            {campaignQuery.error?.message ||
              'Kampanye tidak ditemukan atau Anda tidak memiliki akses.'}
          </p>
          <div className="flex flex-wrap gap-3">
            <Button onClick={campaignQuery.retry}>Coba lagi</Button>
            <LinkButton to="/campaigns" variant="secondary">
              Kembali ke daftar kampanye
            </LinkButton>
          </div>
        </div>
      </section>
    );
  }

  const display = toCampaignDisplay(campaignQuery.campaign);
  const postById = new Map(postsQuery.posts.map((post) => [post.id, post]));
  const topNotes = notesQuery.notes.filter((note) => !note.parentId);
  const repliesOf = (noteId: string) => notesQuery.notes.filter((note) => note.parentId === noteId);

  const renderNote = (note: CampaignNote, isReply: boolean) => {
    const view = toNoteDisplay(note);
    return (
      <li
        key={note.id}
        className={[
          'rounded-xl border bg-panel p-4 shadow-panel',
          note.pinned ? 'border-brand' : 'border-line-soft',
          isReply ? 'ml-4 sm:ml-8' : '',
        ].join(' ')}
      >
        <div className="flex flex-wrap items-center gap-2">
          {note.pinned && <Badge>Disematkan</Badge>}
          {note.resolved && <Badge tone="positive">Selesai</Badge>}
          <span className="text-xs text-ink-muted">
            {view.dateLabel}
            {view.edited ? ' · Diubah' : ''}
          </span>
        </div>

        {editingNoteId === note.id ? (
          <div className="mt-3 space-y-3">
            <textarea
              aria-label="Ubah isi catatan"
              value={editingText}
              onChange={(e) => setEditingText(e.target.value)}
              rows={3}
              className="w-full rounded-lg border border-line bg-panel p-3 text-sm text-ink"
            />
            <div className="flex flex-wrap gap-2">
              <Button
                disabled={busy !== null}
                loading={busy === `edit-note-${note.id}`}
                onClick={() => handleEditNote(note)}
              >
                Simpan perubahan
              </Button>
              <Button
                secondary
                disabled={busy !== null}
                onClick={() => {
                  setEditingNoteId(null);
                  setEditingText('');
                }}
              >
                Batal
              </Button>
            </div>
          </div>
        ) : (
          <p className="mt-3 whitespace-pre-wrap break-words text-sm leading-6 text-ink">
            {view.content}
          </p>
        )}

        <div className="mt-4 flex flex-wrap items-center gap-2">
          {NOTE_REACTION_EMOJIS.map((emoji) => {
            const reaction = view.reactions.find((r) => r.emoji === emoji);
            return (
              <button
                key={emoji}
                type="button"
                disabled={busy !== null}
                onClick={() => handleReaction(note, emoji)}
                aria-pressed={reaction?.reactedByMe === true}
                aria-label={`Reaksi ${emoji}${reaction ? `, ${reaction.count}` : ''}`}
                className={[
                  'inline-flex min-h-9 items-center gap-1 rounded-lg border px-2 text-sm',
                  reaction?.reactedByMe
                    ? 'border-brand bg-brand-tint text-brand-ink'
                    : 'border-line bg-panel text-ink-muted hover:bg-hover',
                ].join(' ')}
              >
                <span aria-hidden="true">{emoji}</span>
                {reaction && <span className="text-xs tabular-nums">{reaction.count}</span>}
              </button>
            );
          })}
        </div>

        <div className="mt-3 flex flex-wrap gap-2 border-t border-line-soft pt-3">
          <Button
            secondary
            disabled={busy !== null}
            loading={busy === 'pin'}
            onClick={() => handlePin(note)}
          >
            {note.pinned ? 'Lepas sematan' : 'Sematkan'}
          </Button>
          <Button
            secondary
            disabled={busy !== null}
            loading={busy === 'resolve'}
            onClick={() => handleResolve(note)}
          >
            {note.resolved ? 'Buka kembali' : 'Tandai selesai'}
          </Button>
          {!isReply && (
            <Button
              secondary
              disabled={busy !== null}
              onClick={() => {
                setReplyTo(replyTo === note.id ? null : note.id);
                setReplyText('');
              }}
            >
              Balas
            </Button>
          )}
          {note.mine && (
            <>
              <Button
                secondary
                disabled={busy !== null}
                onClick={() => {
                  setEditingNoteId(note.id);
                  setEditingText(note.content);
                }}
              >
                Ubah
              </Button>
              <Button
                secondary
                disabled={busy !== null}
                loading={busy === 'delete-note'}
                onClick={() => handleDeleteNote(note)}
              >
                Hapus catatan
              </Button>
            </>
          )}
        </div>

        {!isReply && replyTo === note.id && (
          <div className="mt-3 space-y-2">
            <label htmlFor={`reply-${note.id}`} className="text-xs font-semibold text-ink">
              Balasan satu tingkat
            </label>
            <textarea
              id={`reply-${note.id}`}
              value={replyText}
              onChange={(e) => setReplyText(e.target.value)}
              rows={2}
              placeholder="Tulis balasan"
              className="w-full rounded-lg border border-line bg-panel p-3 text-sm text-ink"
            />
            <div className="flex flex-wrap gap-2">
              <Button
                disabled={busy !== null}
                loading={busy === `reply-${note.id}`}
                onClick={() => handleReply(note.id)}
              >
                Kirim balasan
              </Button>
              <Button secondary disabled={busy !== null} onClick={() => setReplyTo(null)}>
                Batal
              </Button>
            </div>
          </div>
        )}
      </li>
    );
  };

  return (
    <div className="space-y-8">
      <header className="flex flex-wrap items-start justify-between gap-4 border-b border-line-soft pb-6">
        <div className="min-w-0 space-y-3">
          <p className="text-xs font-bold uppercase tracking-[0.14em] text-brand-ink">
            Kampanye
          </p>
          <h1 className="text-3xl font-bold tracking-tight text-ink sm:text-4xl">
            {display.name}
          </h1>
          <p className="text-sm font-medium text-ink-muted">{display.dateLabel}</p>
          {display.description && (
            <p className="max-w-2xl text-sm leading-6 text-ink-muted">{display.description}</p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone={display.archived ? 'brand' : 'positive'}>{display.statusLabel}</Badge>
          <Button secondary onClick={() => setEditOpen((v) => !v)}>
            {editOpen ? 'Tutup pengubahan' : 'Ubah kampanye'}
          </Button>
          <Button secondary onClick={() => setConfirmDelete(true)}>
            Hapus kampanye
          </Button>
        </div>
      </header>

      <div className="flex flex-wrap gap-3">
        <LinkButton to="/campaigns" variant="secondary">
          Kembali ke daftar kampanye
        </LinkButton>
      </div>

      {actionError && <ErrorBox message={actionError} />}
      {actionSuccess && (
        <p role="status" className="text-sm font-medium text-positive">
          {actionSuccess}
        </p>
      )}

      {confirmDelete && (
        <section
          role="dialog"
          aria-labelledby="konfirmasi-hapus-kampanye"
          className="rounded-xl border border-line bg-panel p-5 shadow-panel"
        >
          <h2 id="konfirmasi-hapus-kampanye" className="text-base font-bold text-ink">
            Hapus kampanye ini?
          </h2>
          <p className="mt-2 text-sm leading-6 text-ink-muted">
            Kampanye akan dihapus dari daftar. Tindakan ini tidak dapat dibatalkan dari
            halaman ini.
          </p>
          <div className="mt-4 flex flex-wrap gap-3">
            <Button
              disabled={busy !== null}
              loading={busy === 'delete-campaign'}
              onClick={handleDeleteCampaign}
            >
              Ya, hapus kampanye
            </Button>
            <Button secondary disabled={busy !== null} onClick={() => setConfirmDelete(false)}>
              Batal
            </Button>
          </div>
        </section>
      )}

      {editOpen && (
        <section
          aria-labelledby="ubah-kampanye"
          className="rounded-xl border border-line bg-panel p-6 shadow-panel"
        >
          <h2 id="ubah-kampanye" className="text-lg font-bold text-ink">
            Ubah informasi dasar
          </h2>
          <FormProvider {...editForm}>
            <form
              noValidate
              onSubmit={editForm.handleSubmit(handleSaveCampaign)}
              className="mt-4 grid gap-4 sm:grid-cols-2"
            >
              <Input name="name" label="Nama kampanye" defaultValue={display.name} />
              <Input
                name="description"
                label="Deskripsi"
                defaultValue={display.description || ''}
              />
              <Input
                name="startDate"
                label="Tanggal mulai"
                type="date"
                defaultValue={campaignQuery.campaign.startDate?.slice(0, 10) || ''}
              />
              <Input
                name="endDate"
                label="Tanggal akhir"
                type="date"
                defaultValue={campaignQuery.campaign.endDate?.slice(0, 10) || ''}
              />
              <label className="flex min-h-11 items-center gap-2 text-sm font-semibold text-ink sm:col-span-2">
                <input
                  type="checkbox"
                  {...editForm.register('archived')}
                  className="h-5 w-5 accent-brand"
                />
                Arsipkan kampanye
              </label>
              <div className="flex flex-wrap gap-3 sm:col-span-2">
                <Button type="submit" loading={busy === 'campaign'} disabled={busy !== null}>
                  Simpan perubahan
                </Button>
                <Button type="button" secondary onClick={() => setEditOpen(false)}>
                  Batal
                </Button>
              </div>
            </form>
          </FormProvider>
        </section>
      )}

      <section aria-labelledby="item-kampanye" className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <h2 id="item-kampanye" className="text-2xl font-bold tracking-tight text-ink">
            Item kampanye
          </h2>
          <Badge>{itemsQuery.items.length} item</Badge>
        </div>

        <div className="rounded-xl border border-line bg-panel p-5 shadow-panel">
          <h3 className="text-sm font-bold text-ink">Tambah postingan</h3>
          {postsQuery.status === 'loading' && (
            <p role="status" className="mt-3 text-sm text-ink-muted">
              Memuat daftar postingan…
            </p>
          )}
          {postsQuery.status === 'error' && (
            <div className="mt-3">
              <ErrorBox
                message={postsQuery.error?.message || 'Daftar postingan belum dapat dimuat.'}
                onRetry={postsQuery.retry}
              />
            </div>
          )}
          {postsQuery.status === 'empty' && (
            <p className="mt-3 text-sm text-ink-muted">
              Belum ada postingan di organisasi ini. Buat postingan terlebih dahulu sebelum
              menambahkannya ke kampanye.
            </p>
          )}
          {postsQuery.status === 'ready' && (
            <div className="mt-3 flex flex-wrap items-end gap-3">
              <div className="min-w-0 flex-1">
                <label htmlFor="pilih-postingan" className="text-sm font-semibold text-ink">
                  Pilih postingan
                </label>
                <select
                  id="pilih-postingan"
                  value={selectedPostId}
                  onChange={(e) => setSelectedPostId(e.target.value)}
                  className="mt-2 h-11 w-full rounded-lg border border-line bg-panel px-3 text-sm text-ink"
                >
                  <option value="">Pilih postingan…</option>
                  {postsQuery.posts.map((post) => {
                    const view = toPostDisplay(post);
                    const label = view.title || view.content || 'Postingan tanpa judul';
                    return (
                      <option key={post.id} value={post.id}>
                        {label.length > 90 ? `${label.slice(0, 87)}…` : label}
                      </option>
                    );
                  })}
                </select>
              </div>
              <Button
                disabled={busy !== null || !selectedPostId}
                loading={busy === 'add-post'}
                onClick={handleAddPost}
              >
                Tambahkan
              </Button>
            </div>
          )}
        </div>

        {itemsQuery.status === 'loading' && <PageSkeleton />}
        {itemsQuery.status === 'error' && (
          <ErrorBox
            message={itemsQuery.error?.message || 'Item kampanye belum dapat dimuat.'}
            onRetry={itemsQuery.retry}
          />
        )}
        {itemsQuery.status === 'empty' && (
          <EmptyState
            title="Belum ada item"
            description="Tambahkan postingan dari organisasi Anda untuk mulai menyusun kampanye."
          />
        )}
        {itemsQuery.status === 'ready' && (
          <ul className="divide-y divide-line-soft overflow-hidden rounded-xl border border-line-soft bg-panel shadow-panel">
            {itemsQuery.items.map((item) => {
              const key = `${item.entityType}:${item.entityId}`;
              const label =
                item.entityType === 'post' && postById.has(item.entityId)
                  ? (() => {
                      const view = toPostDisplay(postById.get(item.entityId)!);
                      return view.title || view.content || 'Postingan tanpa judul';
                    })()
                  : null;
              return (
                <li
                  key={key}
                  className="flex flex-wrap items-center justify-between gap-3 px-5 py-4"
                >
                  <div className="min-w-0 space-y-1">
                    <Badge>{ENTITY_LABELS[item.entityType as EntitySlug] || 'Item terkait'}</Badge>
                    <p className="line-clamp-2 text-sm font-semibold text-ink">
                      {label || 'Item terkait (tanpa pratinjau)'}
                    </p>
                  </div>
                  <Button
                    secondary
                    disabled={busy !== null}
                    loading={busy === 'item'}
                    onClick={() => handleRemoveItem(item)}
                  >
                    Hapus item
                  </Button>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section aria-labelledby="catatan-kampanye" className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <h2 id="catatan-kampanye" className="text-2xl font-bold tracking-tight text-ink">
            Catatan
          </h2>
          <Badge>{notesQuery.notes.length} catatan</Badge>
        </div>

        <div className="rounded-xl border border-line bg-panel p-5 shadow-panel">
          <label htmlFor="catatan-baru" className="text-sm font-bold text-ink">
            Tulis catatan
          </label>
          <textarea
            id="catatan-baru"
            value={noteText}
            onChange={(e) => setNoteText(e.target.value)}
            rows={3}
            placeholder="Tulis catatan untuk tim (teks biasa)"
            className="mt-2 w-full rounded-lg border border-line bg-panel p-3 text-sm text-ink"
          />
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <Button
              disabled={busy !== null}
              loading={busy === 'create-note'}
              onClick={handleCreateNote}
            >
              Tambah catatan
            </Button>
            <span className="text-xs text-ink-muted">Teks biasa, bukan HTML.</span>
          </div>
        </div>

        {notesQuery.status === 'loading' && <PageSkeleton />}
        {notesQuery.status === 'error' && (
          <ErrorBox
            message={notesQuery.error?.message || 'Catatan belum dapat dimuat.'}
            onRetry={notesQuery.retry}
          />
        )}
        {notesQuery.status === 'empty' && (
          <EmptyState
            title="Belum ada catatan"
            description="Mulai diskusi kampanye dengan catatan pertama."
          />
        )}
        {notesQuery.status === 'ready' && (
          <ul className="space-y-3">
            {topNotes.map((note) => (
              <li key={`root-${note.id}`} className="space-y-3">
                {renderNote(note, false)}
                {repliesOf(note.id).length > 0 && (
                  <ul className="space-y-3">{repliesOf(note.id).map((r) => renderNote(r, true))}</ul>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
