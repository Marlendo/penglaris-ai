import { apiRequest } from './client';

/** Batas dari DTO & service `ai-suggest.ts` / `ai-suggest-service.ts` (4ax). */
export const AI_SUGGEST_MIN_PREFIX_CHARS = 10;
export const AI_SUGGEST_MAX_PREFIX_CHARS = 4000;
export const AI_SUGGEST_MAX_SUGGESTION_CHARS = 200;
export const AI_SUGGEST_DEBOUNCE_MS = 800;

/**
 * Satu-satunya permukaan AI: POST /ai/suggest body strict {prefix}.
 * Pasca-DTO BE SELALU 200 {suggestion} (kosong pada AI-off/throttle/caps/upstream).
 * Semua kegagalan jalur ini sengaja diam: tidak ada error UI, log, atau storage.
 */
export const aiSuggestApi = {
  suggest: (prefix: string, signal?: AbortSignal): Promise<string> =>
    apiRequest<unknown>('/ai/suggest', {
      method: 'POST',
      body: { prefix },
      signal,
    })
      .then((payload): string => {
        const obj = payload && typeof payload === 'object'
          ? (payload as Record<string, unknown>)
          : null;
        return typeof obj?.suggestion === 'string'
          ? obj.suggestion.slice(0, AI_SUGGEST_MAX_SUGGESTION_CHARS)
          : '';
      })
      .catch(() => ''),
};
