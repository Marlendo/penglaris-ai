import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { PageSkeleton } from '../components/States';
import { SettingsErrorBox } from '../components/settings-config/SettingsErrorBox';
import { Button } from '../components/ui/form/button';
import {
  FACEBOOK_AUTH_INVALID_COPY,
  FACEBOOK_CHANNELS_PATH,
  FACEBOOK_NO_PAGES_COPY,
  facebookTwoStepApi,
  scrubFacebookCallbackParams,
  mapFacebookCallbackError,
  mapFacebookSelectError,
  type FacebookPageOption,
} from '../api/facebook-two-step';

export type FacebookCallbackStatus = 'loading' | 'choosing' | 'success' | 'error' | 'empty';

/** Picker murni: hanya whitelist {id,name,picture} dari BE, tanpa field token/state. */
export function FacebookPagePickerView({
  pages, selectedPageId, onSelectPage, onConfirm, confirming,
}: {
  pages: readonly FacebookPageOption[];
  selectedPageId: string;
  onSelectPage: (id: string) => void;
  onConfirm: () => void;
  confirming: boolean;
}) {
  if (pages.length === 0) {
    return (
      <div className="space-y-4">
        <p className="text-sm leading-6 text-ink-muted">{FACEBOOK_NO_PAGES_COPY}</p>
        <Link
          to={FACEBOOK_CHANNELS_PATH}
          className="inline-flex min-h-9 items-center text-sm font-semibold text-brand-ink hover:underline"
        >
          Kembali ke halaman channel
        </Link>
      </div>
    );
  }

  return (
    <fieldset className="space-y-3">
      <legend className="text-sm font-semibold text-ink">Pilih Page Facebook</legend>
      <ul className="space-y-2">
        {pages.map((page) => (
          <li key={page.id}>
            <label className="flex cursor-pointer items-center gap-3 rounded-lg border border-line-soft bg-soft p-3 text-sm text-ink">
              <input
                type="radio"
                name="facebook-page"
                value={page.id}
                checked={selectedPageId === page.id}
                onChange={() => onSelectPage(page.id)}
                disabled={confirming}
              />
              {page.picture && (
                <img
                  src={page.picture}
                  alt=""
                  className="h-10 w-10 rounded-full object-cover"
                />
              )}
              <span className="min-w-0 font-semibold">{page.name}</span>
            </label>
          </li>
        ))}
      </ul>
      <Button
        type="button"
        loading={confirming}
        disabled={!selectedPageId || confirming}
        onClick={onConfirm}
      >
        {confirming ? 'Menyimpan pilihan…' : 'Konfirmasi Page'}
      </Button>
    </fieldset>
  );
}

export interface FacebookCallbackViewProps {
  status: FacebookCallbackStatus;
  error: string | null;
  connectedPageName: string | null;
  pages: readonly FacebookPageOption[];
  selectedPageId: string;
  onSelectPage: (id: string) => void;
  onConfirm: () => void;
  confirming: boolean;
}

/** Tampilan murni dua-langkah Facebook; code, state, intermediateState, dan token tidak pernah dirender. */
export function FacebookCallbackView({
  status, error, connectedPageName, pages, selectedPageId, onSelectPage, onConfirm, confirming,
}: FacebookCallbackViewProps) {
  return (
    <div className="mx-auto max-w-2xl space-y-6 py-8">
      <header className="space-y-2 border-b border-line-soft pb-5">
        <p className="text-xs font-bold uppercase tracking-[0.14em] text-brand-ink">
          Penghubungan channel
        </p>
        <h1 className="text-3xl font-bold tracking-tight text-ink">Facebook</h1>
      </header>

      <section
        aria-labelledby="status-penghubungan"
        className="space-y-4 rounded-xl border border-line bg-panel p-6 shadow-panel"
      >
        <h2 id="status-penghubungan" className="text-xl font-bold tracking-tight text-ink">
          {status === 'loading' && 'Menyelesaikan penghubungan…'}
          {status === 'choosing' && 'Pilih Page Facebook'}
          {status === 'success' && `Facebook terhubung ke ${connectedPageName ?? 'Page pilihan Anda'}.`}
          {status === 'error' && 'Penghubungan belum selesai'}
          {status === 'empty' && 'Tautan penghubungan tidak lengkap'}
        </h2>

        {status === 'loading' && (
          <>
            <PageSkeleton />
            <p role="status" aria-live="polite" className="text-sm text-ink-muted">
              Menyelesaikan penghubungan…
            </p>
          </>
        )}

        {status === 'choosing' && (
          <div className="space-y-4">
            <p className="text-sm leading-6 text-ink-muted">
              Pilih Page yang akan digunakan untuk menerbitkan teks. Token Page diambil dan
              disimpan terenkripsi di server setelah konfirmasi.
            </p>
            <FacebookPagePickerView
              pages={pages}
              selectedPageId={selectedPageId}
              onSelectPage={onSelectPage}
              onConfirm={onConfirm}
              confirming={confirming}
            />
          </div>
        )}

        {status === 'success' && (
          <>
            <p role="status" className="text-sm leading-6 text-ink-muted">
              Channel Facebook tersimpan terenkripsi di server dan tidak ditampilkan kembali.
            </p>
            <Link
              to={FACEBOOK_CHANNELS_PATH}
              className="inline-flex min-h-11 items-center text-sm font-semibold text-brand-ink hover:underline"
            >
              Kembali ke halaman channel →
            </Link>
          </>
        )}

        {status === 'error' && (
          <div className="space-y-4">
            <SettingsErrorBox message={error} />
            <Link
              to={FACEBOOK_CHANNELS_PATH}
              className="inline-flex min-h-9 items-center text-sm font-semibold text-brand-ink hover:underline"
            >
              Mulai lagi dari halaman channel
            </Link>
          </div>
        )}

        {status === 'empty' && (
          <div className="space-y-4">
            <p className="text-sm leading-6 text-ink-muted">
              Tautan penghubungan Facebook tidak memiliki kode atau state yang diperlukan.
              Mulai lagi dari halaman channel.
            </p>
            <Link
              to={FACEBOOK_CHANNELS_PATH}
              className="inline-flex min-h-9 items-center text-sm font-semibold text-brand-ink hover:underline"
            >
              Kembali ke halaman channel
            </Link>
          </div>
        )}
      </section>
    </div>
  );
}

/** Callback Facebook dua-langkah pada path persis /integrations/social/facebook. */
export function FacebookCallbackPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  // Dibaca tepat sekali; sesudah itu code/state dibuang dari URL dan tidak pernah dirender.
  const [params] = useState(() => ({
    code: searchParams.get('code'),
    state: searchParams.get('state'),
  }));
  const [status, setStatus] = useState<FacebookCallbackStatus>('loading');
  const [error, setError] = useState<string | null>(null);
  const [pages, setPages] = useState<readonly FacebookPageOption[]>([]);
  /** Intermediate state HANYA di memori komponen; tidak di storage, URL, atau DOM. */
  const [intermediateState, setIntermediateState] = useState<string | null>(null);
  const [selectedPageId, setSelectedPageId] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [connectedPageName, setConnectedPageName] = useState<string | null>(null);
  const submitted = useRef(false);

  useEffect(() => {
    scrubFacebookCallbackParams(
      searchParams.has('code') || searchParams.has('state'),
      () => setSearchParams({}, { replace: true }),
    );
  }, [searchParams, setSearchParams]);

  useEffect(() => {
    if (submitted.current) return;
    submitted.current = true;
    const { code, state } = params;
    if (
      !code || !state ||
      code.length > 4096 || state.length > 128 ||
      !/^[a-f0-9]{32,128}$/i.test(state)
    ) {
      setStatus(code && state ? 'error' : 'empty');
      setError(code && state ? FACEBOOK_AUTH_INVALID_COPY : null);
      return;
    }
    void (async () => {
      try {
        const result = await facebookTwoStepApi.callback(code, state);
        setIntermediateState(result.intermediateState);
        setPages(result.pages);
        setStatus('choosing');
      } catch (err) {
        setError(mapFacebookCallbackError(err));
        setStatus('error');
      }
    })();
  }, [params]);

  const handleConfirm = () => {
    const page = pages.find((item) => item.id === selectedPageId);
    if (!intermediateState || !page || confirming) return;
    setError(null);
    setConfirming(true);
    void (async () => {
      try {
        await facebookTwoStepApi.select(intermediateState, page.id);
        setIntermediateState(null);
        setConnectedPageName(page.name);
        setStatus('success');
      } catch (err) {
        // State intermediate sekali pakai: dibuang dari memori saat gagal.
        setIntermediateState(null);
        setError(mapFacebookSelectError(err));
        setStatus('error');
      } finally {
        setConfirming(false);
      }
    })();
  };

  return (
    <FacebookCallbackView
      status={status}
      error={error}
      connectedPageName={connectedPageName}
      pages={pages}
      selectedPageId={selectedPageId}
      onSelectPage={setSelectedPageId}
      onConfirm={handleConfirm}
      confirming={confirming}
    />
  );
}
