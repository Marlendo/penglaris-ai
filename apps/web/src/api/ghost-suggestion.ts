import {
  AI_SUGGEST_DEBOUNCE_MS,
  AI_SUGGEST_MAX_PREFIX_CHARS,
  AI_SUGGEST_MAX_SUGGESTION_CHARS,
  AI_SUGGEST_MIN_PREFIX_CHARS,
  aiSuggestApi,
} from './ai-suggest';

export interface GhostSuggestionControllerDeps {
  /** Transport yang dapat diganti di test; produksi memakai aiSuggestApi.suggest. */
  request?: (prefix: string, signal: AbortSignal) => Promise<string>;
  onSuggestion: (suggestion: string, snapshot: string) => void;
  debounceMs?: number;
  minChars?: number;
  maxPrefixChars?: number;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (id: unknown) => void;
}

/**
 * State machine ghost completion: debounce, satu request aktif (abort + sequence guard),
 * snapshot konten untuk menolak respons basi, dan accept pada posisi caret.
 * Tidak pernah menyimpan prefix/suggestion ke storage atau log.
 */
export class GhostSuggestionController {
  private readonly request: (prefix: string, signal: AbortSignal) => Promise<string>;
  private readonly onSuggestion: (suggestion: string, snapshot: string) => void;
  private readonly debounceMs: number;
  private readonly minChars: number;
  private readonly maxPrefixChars: number;
  private readonly setTimer: (fn: () => void, ms: number) => unknown;
  private readonly clearTimer: (id: unknown) => void;

  private timer: unknown = null;
  private inFlight: AbortController | null = null;
  private sequence = 0;
  private latestValue = '';
  private suggestion = '';
  private snapshot = '';

  constructor(deps: GhostSuggestionControllerDeps) {
    this.request = deps.request ?? ((prefix, signal) => aiSuggestApi.suggest(prefix, signal));
    this.onSuggestion = deps.onSuggestion;
    this.debounceMs = deps.debounceMs ?? AI_SUGGEST_DEBOUNCE_MS;
    this.minChars = deps.minChars ?? AI_SUGGEST_MIN_PREFIX_CHARS;
    this.maxPrefixChars = deps.maxPrefixChars ?? AI_SUGGEST_MAX_PREFIX_CHARS;
    this.setTimer = deps.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
    this.clearTimer = deps.clearTimer ?? ((id) => clearTimeout(id as ReturnType<typeof setTimeout>));
  }

  /** Setiap perubahan konten membersihkan pratinjau dan menjadwalkan ulang dari keadaan baru. */
  onValueChange(value: string): void {
    this.latestValue = value;
    this.cancelPending();
    this.emit('', value);
    const prefix = value.slice(0, this.maxPrefixChars);
    if (prefix.trim().length < this.minChars) return;
    const seq = ++this.sequence;
    this.timer = this.setTimer(() => {
      this.timer = null;
      if (seq !== this.sequence || this.latestValue !== value) return;
      const abort = new AbortController();
      this.inFlight = abort;
      let pending: Promise<string>;
      try {
        pending = Promise.resolve(this.request(prefix, abort.signal));
      } catch {
        this.emit('', value);
        return;
      }
      void pending
        .then((text) => {
          if (seq !== this.sequence || abort.signal.aborted || this.latestValue !== value) return;
          const clean = typeof text === 'string'
            ? text.slice(0, AI_SUGGEST_MAX_SUGGESTION_CHARS)
            : '';
          this.emit(clean, value);
        })
        .catch(() => {
          if (seq !== this.sequence || abort.signal.aborted || this.latestValue !== value) return;
          this.emit('', value);
        })
        .finally(() => {
          if (this.inFlight === abort) this.inFlight = null;
        });
    }, this.debounceMs);
  }

  /** Esc, keluar field, atau setelah menerima: batalkan saran yang tampil. */
  clear(): void {
    this.cancelPending();
    this.emit('', '');
  }

  /** Sisipkan saran di caret HANYA bila konten masih identik dengan snapshot. */
  accept(currentValue: string, caret: number): string | null {
    if (
      !this.suggestion ||
      this.snapshot !== currentValue ||
      caret < 0 ||
      caret > currentValue.length
    ) {
      return null;
    }
    const next = currentValue.slice(0, caret) + this.suggestion + currentValue.slice(caret);
    this.clear();
    return next;
  }

  private emit(suggestion: string, snapshot: string): void {
    this.suggestion = suggestion;
    this.snapshot = suggestion ? snapshot : '';
    this.onSuggestion(suggestion, snapshot);
  }

  private cancelPending(): void {
    this.sequence += 1;
    if (this.timer !== null) {
      this.clearTimer(this.timer);
      this.timer = null;
    }
    if (this.inFlight) {
      this.inFlight.abort();
      this.inFlight = null;
    }
  }
}
