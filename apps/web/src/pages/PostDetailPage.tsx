import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { ApiError } from '../api/client';
import {
  formatPostDate,
  getStateActions,
  postApi,
  POST_STATE_LABELS,
  type Post,
  type UpdatePostInput,
} from '../api/posts';
import { PostForm } from '../components/posts/PostForm';
import { PostSocialCommentsSection } from '../components/social-comments/PostSocialCommentsSection';
import {
  PostCommentsSection,
  PostPerformanceSection,
} from '../components/posts/PostEngagementSections';
import { Badge, LinkButton } from '../components/ui/button';
import { Button } from '../components/ui/form/button';
import { PageSkeleton } from '../components/States';

type DetailState = 'loading' | 'empty' | 'error' | 'ready';

export function PostDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [status, setStatus] = useState<DetailState>('loading');
  const [post, setPost] = useState<Post | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [editing, setEditing] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busy, setBusy] = useState<'save' | 'delete' | 'transition' | null>(null);

  const loadPost = useCallback(async () => {
    if (!id) return null;
    return postApi.get(id);
  }, [id]);

  useEffect(() => {
    let active = true;
    setStatus('loading');
    setError(null);
    setEditing(false);
    setConfirmDelete(false);
    setActionError(null);
    loadPost()
      .then((data) => {
        if (!active) return;
        setPost(data);
        setStatus(data ? 'ready' : 'empty');
      })
      .catch((err) => {
        if (!active) return;
        setPost(null);
        setError(err instanceof ApiError ? err : new ApiError('NETWORK_ERROR', 0));
        setStatus('error');
      });
    return () => {
      active = false;
    };
  }, [loadPost, attempt]);

  const retry = () => setAttempt((n) => n + 1);

  const handleUpdate = async (payload: UpdatePostInput) => {
    if (!id) return;
    setActionError(null);
    setBusy('save');
    try {
      await postApi.update(id, payload);
      // Tanpa optimistic update: detail diambil ulang dari server.
      const fresh = await loadPost();
      setPost(fresh);
      setEditing(false);
    } catch (err) {
      throw err;
    } finally {
      setBusy(null);
    }
  };

  const handleTransition = async (patch: UpdatePostInput) => {
    if (!id) return;
    setActionError(null);
    setBusy('transition');
    try {
      await postApi.update(id, patch);
      const fresh = await loadPost();
      setPost(fresh);
    } catch (err) {
      setActionError(err instanceof ApiError ? err.message : 'Tidak dapat memperbarui status. Coba lagi.');
    } finally {
      setBusy(null);
    }
  };

  const handleDelete = async () => {
    if (!id) return;
    setActionError(null);
    setBusy('delete');
    try {
      await postApi.remove(id);
      navigate('/posts', { replace: true });
    } catch (err) {
      setActionError(err instanceof ApiError ? err.message : 'Tidak dapat menghapus postingan. Coba lagi.');
      setBusy(null);
    }
  };

  const summaryTitle = post?.title || (post ? post.content.slice(0, 60) : '');

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          to="/posts"
          className="inline-flex min-h-11 items-center text-sm font-semibold text-brand-ink hover:underline"
        >
          ← Kembali ke postingan
        </Link>
        {status === 'ready' && post && (
          <Badge tone={post.state === 'DRAFT' ? 'brand' : 'positive'}>
            {POST_STATE_LABELS[post.state]}
          </Badge>
        )}
      </div>

      {status === 'loading' && <PageSkeleton />}

      {status === 'empty' && (
        <section className="rounded-xl border border-line bg-panel p-6 shadow-panel sm:p-8">
          <div className="flex flex-col items-start gap-3">
            <Badge>Postingan tidak ditemukan</Badge>
            <h1 className="text-2xl font-bold tracking-tight text-ink">
              Postingan ini tidak tersedia
            </h1>
            <p className="max-w-xl text-sm leading-6 text-ink-muted">
              Postingan mungkin telah dihapus atau tidak dapat diakses dari akun ini.
            </p>
            <LinkButton to="/posts">Lihat daftar postingan</LinkButton>
          </div>
        </section>
      )}

      {status === 'error' && (
        <section
          role="alert"
          className="rounded-xl border border-line bg-panel p-6 shadow-panel sm:p-8"
        >
          <div className="flex flex-col items-start gap-3">
            <Badge>Detail belum termuat</Badge>
            <h1 className="text-2xl font-bold tracking-tight text-ink">
              Detail postingan belum dapat dimuat
            </h1>
            <p className="max-w-xl text-sm leading-6 text-ink-muted">
              {error?.message ||
                'Tidak dapat terhubung ke layanan. Periksa koneksi lalu coba lagi.'}
            </p>
            <div className="mt-1 flex flex-wrap gap-3">
              <Button onClick={retry}>Coba lagi</Button>
              <LinkButton to="/posts" variant="secondary">
                Kembali ke postingan
              </LinkButton>
            </div>
          </div>
        </section>
      )}

      {status === 'ready' && post && (
        <>
          <header className="space-y-3 border-b border-line-soft pb-6">
            <p className="text-xs font-bold uppercase tracking-[0.14em] text-brand-ink">
              Detail postingan
            </p>
            <h1 className="text-3xl font-bold tracking-tight text-ink sm:text-4xl">
              {post.title || 'Postingan tanpa judul'}
            </h1>
            <dl className="flex flex-wrap gap-x-8 gap-y-2 text-sm text-ink-muted">
              <div>
                <dt className="font-semibold text-ink">Waktu terbit</dt>
                <dd>{formatPostDate(post.publishDate)}</dd>
              </div>
            </dl>
          </header>

          <section
            aria-label="Isi postingan"
            className="rounded-xl border border-line bg-panel p-6 shadow-panel"
          >
            <h2 className="text-base font-bold text-ink">Konten</h2>
            <p className="mt-3 whitespace-pre-wrap text-sm leading-7 text-ink">
              {post.content}
            </p>
          </section>

          {actionError && (
            <div
              role="alert"
              className="rounded-lg border border-line bg-danger-tint p-4 text-sm leading-6 text-danger"
            >
              <p>{actionError}</p>
              <Button
                secondary
                disabled={busy !== null}
                onClick={() => setActionError(null)}
                className="mt-2"
              >
                Tutup pesan
              </Button>
            </div>
          )}

          {!editing && (
            <section
              aria-label="Tindakan postingan"
              className="flex flex-wrap items-center gap-3 rounded-xl border border-line bg-nav p-5 shadow-panel"
            >
              {post.state === 'PUBLISHED' || post.state === 'PUBLISHING' ? (
                <p className="text-sm leading-6 text-ink-muted">
                  Postingan yang sudah terbit tidak dapat diubah atau dipindahkan statusnya.
                </p>
              ) : (
                <>
                  <Button
                    disabled={busy !== null}
                    onClick={() => {
                      setActionError(null);
                      setEditing(true);
                    }}
                  >
                    Ubah postingan
                  </Button>
                  {getStateActions(post).map((action) => (
                    <Button
                      key={action.label}
                      secondary
                      disabled={busy !== null}
                      loading={busy === 'transition'}
                      onClick={() => handleTransition(action.patch)}
                    >
                      {action.label}
                    </Button>
                  ))}
                </>
              )}
              <Button
                danger
                disabled={busy !== null}
                onClick={() => {
                  setActionError(null);
                  setConfirmDelete(true);
                }}
              >
                Hapus postingan
              </Button>
              {busy === 'transition' && (
                <p role="status" className="text-sm text-ink-muted">
                  Sedang memperbarui status…
                </p>
              )}
            </section>
          )}

          {editing && (
            <section
              aria-labelledby="ubah-postingan"
              className="rounded-xl border border-line bg-nav p-6 shadow-panel sm:p-7"
            >
              <h2
                id="ubah-postingan"
                className="mb-5 text-lg font-bold tracking-tight text-ink"
              >
                Ubah postingan
              </h2>
              <PostForm
                mode="edit"
                initial={post}
                submitLabel="Simpan perubahan"
                onSubmit={handleUpdate}
                onCancel={() => setEditing(false)}
              />
            </section>
          )}

          <PostPerformanceSection postId={id || ''} />
          <PostCommentsSection postId={id || ''} />
          <PostSocialCommentsSection postId={id || ''} />

          {confirmDelete && (
            <div
              role="alertdialog"
              aria-modal="true"
              aria-labelledby="konfirmasi-hapus"
              aria-describedby="ringkasan-hapus"
              className="fixed inset-0 z-50 flex items-center justify-center bg-ink/40 p-4"
            >
              <div className="w-full max-w-md space-y-4 rounded-xl border border-line bg-panel p-6 shadow-panel">
                <h2
                  id="konfirmasi-hapus"
                  className="text-lg font-bold tracking-tight text-ink"
                >
                  Hapus postingan ini?
                </h2>
                <p
                  id="ringkasan-hapus"
                  className="text-sm leading-6 text-ink-muted"
                >
                  Tindakan ini akan menghapus permanen postingan berikut:
                </p>
                <div className="rounded-lg border border-line bg-nav p-4 text-sm">
                  <p className="font-bold text-ink">{summaryTitle}</p>
                  <p className="mt-1 text-ink-muted">
                    Status: {POST_STATE_LABELS[post.state]} · Waktu terbit:{' '}
                    {formatPostDate(post.publishDate)}
                  </p>
                </div>
                <div className="flex flex-wrap gap-3">
                  <Button
                    danger
                    disabled={busy !== null}
                    loading={busy === 'delete'}
                    onClick={handleDelete}
                  >
                    Ya, hapus postingan
                  </Button>
                  <Button
                    secondary
                    disabled={busy !== null}
                    onClick={() => setConfirmDelete(false)}
                  >
                    Batal
                  </Button>
                </div>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
