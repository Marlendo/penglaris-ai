import { useEffect, useState } from 'react';
import {
  normalizePublicAnalyticsReport,
  normalizePublicCampaignReport,
  normalizePublicDesignMetadata,
  publicShareApi,
  PublicShareError,
  type PublicAnalyticsReport,
  type PublicCampaignReport,
  type PublicDesignMetadata,
} from '../api/public-shares';
import type { ShareKind } from '../app/public-content';
import type { QueryState } from './use-post-query';

export type PublicShareData =
  | { kind: 'analytics'; report: PublicAnalyticsReport }
  | { kind: 'campaign'; report: PublicCampaignReport }
  | { kind: 'design'; report: PublicDesignMetadata };

/** Satu hook per resource laporan share publik; tanpa auth bootstrap, 4 state eksplisit. */
export function usePublicShareQuery(kind: ShareKind, token: string) {
  const [status, setStatus] = useState<QueryState>('loading');
  const [data, setData] = useState<PublicShareData | null>(null);
  const [errorCode, setErrorCode] = useState<PublicShareError['code'] | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    setStatus('loading');
    setData(null);
    setErrorCode(null);
    publicShareApi
      .report(kind, token)
      .then((payload) => {
        if (!active) return;
        if (kind === 'analytics') {
          setData({ kind, report: normalizePublicAnalyticsReport(payload) });
        } else if (kind === 'campaign') {
          setData({ kind, report: normalizePublicCampaignReport(payload) });
        } else {
          const report = normalizePublicDesignMetadata(payload);
          if (!report) {
            setErrorCode('ERROR');
            setStatus('error');
            return;
          }
          setData({ kind, report });
        }
        setStatus('ready');
      })
      .catch((err) => {
        if (!active) return;
        const code = err instanceof PublicShareError ? err.code : 'ERROR';
        setErrorCode(code);
        setStatus(code === 'NOT_FOUND' ? 'empty' : 'error');
      });
    return () => {
      active = false;
    };
  }, [kind, token, attempt]);

  return {
    status,
    data,
    errorCode,
    retry: () => setAttempt((n) => n + 1),
  };
}

export type PreviewState = 'loading' | 'ready' | 'unavailable' | 'error';

/** Satu hook per resource pratinjau desain; 404 jujur → unavailable, tanpa gambar palsu. */
export function usePublicDesignPreviewQuery(token: string, enabled: boolean) {
  const [status, setStatus] = useState<PreviewState>('loading');
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<PublicShareError['code'] | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!enabled) return;
    let active = true;
    let url: string | null = null;
    setStatus('loading');
    setPreviewUrl(null);
    setErrorCode(null);

    publicShareApi
      .designPreview(token)
      .then((blob) => {
        if (!active) return;
        if (!blob) {
          setStatus('unavailable');
          return;
        }
        url = URL.createObjectURL(blob);
        setPreviewUrl(url);
        setStatus('ready');
      })
      .catch((err) => {
        if (!active) return;
        setErrorCode(err instanceof PublicShareError ? err.code : 'ERROR');
        setStatus('error');
      });

    return () => {
      active = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [token, enabled, attempt]);

  return {
    status,
    previewUrl,
    errorCode,
    retry: () => setAttempt((n) => n + 1),
  };
}
