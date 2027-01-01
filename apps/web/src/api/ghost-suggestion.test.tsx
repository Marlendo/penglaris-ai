import { afterEach, describe, expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { FormProvider, useForm } from 'react-hook-form';
import { GhostSuggestionPreview } from '../components/posts/GhostSuggestionPreview';
import { PostForm } from '../components/posts/PostForm';
import {
  AI_SUGGEST_DEBOUNCE_MS,
  AI_SUGGEST_MAX_PREFIX_CHARS,
  AI_SUGGEST_MIN_PREFIX_CHARS,
  aiSuggestApi,
} from './ai-suggest';
import { GhostSuggestionController } from './ghost-suggestion';
import { CSRF_HEADER_NAME, ORG_HEADER_NAME, setActiveOrgHeader } from './client';

const originalFetch = globalThis.fetch;
const originalDocument = globalThis.document;
afterEach(() => {
  globalThis.fetch = originalFetch;
  globalThis.document = originalDocument;
  setActiveOrgHeader(null);
});

function createFakeTimers() {
  let now = 0;
  let seq = 0;
  const scheduled = new Map<number, { at: number; fn: () => void }>();
  return {
    setTimer: (fn: () => void, ms: number) => {
      const key = ++seq;
      scheduled.set(key, { at: now + ms, fn });
      return key;
    },
    clearTimer: (key: unknown) => { scheduled.delete(key as number); },
    advance: (ms: number) => {
      const target = now + ms;
      for (;;) {
        const next = [...scheduled.entries()]
          .filter(([, entry]) => entry.at <= target)
          .sort((a, b) => a[1].at - b[1].at)[0];
        if (!next) break;
        now = next[1].at;
        scheduled.delete(next[0]);
        next[1].fn();
      }
      now = target;
    },
    pending: () => scheduled.size,
  };
}

async function flush() {
  for (let i = 0; i < 8; i += 1) await Promise.resolve();
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (err: unknown) => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

const PREFIX = 'Halo sahabat, hari ini saya ingin berbagi cerita tentang perjalanan';
const SUGGESTION = 'dan pelajaran yang saya dapat sepanjang jalan.';

describe('kontrak BE 4ax POST /ai/suggest', () => {
  test('DTO strict {prefix} min 1 max 4000; pasca-DTO selalu 200 {suggestion}', async () => {
    const route = await Bun.file(new URL('../../../../apps/api/src/routes/ai-suggest.ts', import.meta.url)).text();
    expect(route).toContain('z.object({ prefix: z.string().min(1).max(4000) }).strict()');
    expect(route).toContain("route.post('/ai/suggest'");
    expect(route).not.toContain('billingGuard(');
    expect(route).not.toContain('requirePermission(');
    const service = await Bun.file(new URL('../../../../apps/api/src/services/ai-suggest-service.ts', import.meta.url)).text();
    expect(service).toContain('const MIN_PREFIX = 10;');
    expect(service).toContain('const CONTEXT_CHARS = 800;');
    expect(service).toContain('const MAX_SUGGESTION_CHARS = 200;');
    expect(service).toContain('Promise<{ suggestion: string }>');
    expect(AI_SUGGEST_MIN_PREFIX_CHARS).toBe(10);
    expect(AI_SUGGEST_MAX_PREFIX_CHARS).toBe(4000);
    expect(AI_SUGGEST_DEBOUNCE_MS).toBe(800);
  });

  test('api mengirim body strict {prefix} + CSRF, mengembalikan suggestion atau kosong diam', async () => {
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(url), init });
      return new Response(JSON.stringify({ success: true, data: { suggestion: SUGGESTION } }), {
        status: 200, headers: { 'content-type': 'application/json' },
      });
    }) as unknown as typeof fetch;
    globalThis.document = { cookie: 'csrf_token=token-dummy' } as Document;
    setActiveOrgHeader('org_internal');

    expect(await aiSuggestApi.suggest(PREFIX)).toBe(SUGGESTION);
    expect(calls[0]?.url).toBe('/api/ai/suggest');
    expect(calls[0]?.init?.method).toBe('POST');
    expect(JSON.parse(String(calls[0]?.init?.body))).toEqual({ prefix: PREFIX });
    expect((calls[0]?.init?.headers as Record<string, string>)[CSRF_HEADER_NAME]).toBe('token-dummy');
    expect((calls[0]?.init?.headers as Record<string, string>)[ORG_HEADER_NAME]).toBe('org_internal');

    globalThis.fetch = (async () => new Response(
      JSON.stringify({ success: true, data: { suggestion: '' } }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    )) as unknown as typeof fetch;
    expect(await aiSuggestApi.suggest(PREFIX)).toBe('');

    for (const status of [400, 401, 403, 500]) {
      globalThis.fetch = (async () => new Response(
        JSON.stringify({ success: false, code: 'X', message: 'RAHASIA_INTERNAL' }),
        { status, headers: { 'content-type': 'application/json' } },
      )) as unknown as typeof fetch;
      expect(await aiSuggestApi.suggest(PREFIX)).toBe('');
    }
    globalThis.fetch = (async () => { throw new Error('network down'); }) as unknown as typeof fetch;
    expect(await aiSuggestApi.suggest(PREFIX)).toBe('');
  });
});

describe('debounce, minimal karakter, dan request tunggal', () => {
  test('tidak memanggil sebelum jeda 800ms dan tidak memanggil di bawah 10 karakter', async () => {
    const timers = createFakeTimers();
    const requests: string[] = [];
    const emissions: Array<{ suggestion: string; snapshot: string }> = [];
    const controller = new GhostSuggestionController({
      request: async (prefix) => { requests.push(prefix); return SUGGESTION; },
      onSuggestion: (suggestion, snapshot) => emissions.push({ suggestion, snapshot }),
      setTimer: timers.setTimer,
      clearTimer: timers.clearTimer,
    });

    controller.onValueChange('Pendek');
    timers.advance(5000);
    expect(requests).toEqual([]);
    controller.onValueChange('   abcd    ');
    timers.advance(5000);
    expect(requests).toEqual([]);

    controller.onValueChange(PREFIX);
    timers.advance(799);
    expect(requests).toEqual([]);
    timers.advance(1);
    await flush();
    expect(requests).toEqual([PREFIX]);
    expect(emissions.at(-1)).toEqual({ suggestion: SUGGESTION, snapshot: PREFIX });
  });

  test('perubahan baru membatalkan timer & request lama (AbortController + sequence guard)', async () => {
    const timers = createFakeTimers();
    const first = deferred<string>();
    const aborted: boolean[] = [];
    const requests: string[] = [];
    const emissions: Array<{ suggestion: string }> = [];
    const controller = new GhostSuggestionController({
      request: (prefix, signal) => {
        requests.push(prefix);
        signal.addEventListener('abort', () => aborted.push(signal.aborted));
        return prefix.startsWith('A') ? first.promise : Promise.resolve('saran kedua');
      },
      onSuggestion: (suggestion) => emissions.push({ suggestion }),
      setTimer: timers.setTimer,
      clearTimer: timers.clearTimer,
    });

    const firstText = 'A'.repeat(12);
    const secondText = 'B'.repeat(12);
    controller.onValueChange(firstText);
    timers.advance(800);
    expect(requests).toEqual([firstText]);

    controller.onValueChange(secondText);
    expect(aborted).toEqual([true]);
    expect(emissions.at(-1)).toEqual({ suggestion: '' });
    timers.advance(800);
    await flush();
    expect(requests).toEqual([firstText, secondText]);
    // Respons basi dari request pertama diabaikan.
    first.resolve('saran basi');
    await flush();
    expect(emissions.at(-1)).toEqual({ suggestion: 'saran kedua' });
  });

  test('prefix dipotong maks 4000 karakter sesuai DTO BE; snapshot tetap konten penuh', async () => {
    const timers = createFakeTimers();
    const requests: string[] = [];
    const emissions: Array<{ suggestion: string; snapshot: string }> = [];
    const long = 'x'.repeat(5000);
    const controller = new GhostSuggestionController({
      request: async (prefix) => { requests.push(prefix); return SUGGESTION; },
      onSuggestion: (suggestion, snapshot) => emissions.push({ suggestion, snapshot }),
      setTimer: timers.setTimer,
      clearTimer: timers.clearTimer,
    });
    controller.onValueChange(long);
    timers.advance(800);
    await flush();
    expect(requests[0]).toHaveLength(4000);
    expect(emissions.at(-1)).toEqual({ suggestion: SUGGESTION, snapshot: long });
    expect(controller.accept(long, 10)).toContain(SUGGESTION);
  });
});

describe('accept di caret, pratinjau redup, dan diam saat kosong/error', () => {
  test('accept menyisipkan di caret hanya bila konten masih sama dengan snapshot', async () => {
    const timers = createFakeTimers();
    const controller = new GhostSuggestionController({
      request: async () => SUGGESTION,
      onSuggestion: () => {},
      setTimer: timers.setTimer,
      clearTimer: timers.clearTimer,
    });
    controller.onValueChange(PREFIX);
    timers.advance(800);
    await flush();
    expect(controller.accept('konten berbeda', 5)).toBeNull();
    expect(controller.accept(PREFIX, 6)).toBe(PREFIX.slice(0, 6) + SUGGESTION + PREFIX.slice(6));
    // Setelah accept, pratinjau dibersihkan.
    expect(controller.accept(PREFIX, 6)).toBeNull();
  });

  test('suggestion kosong & kegagalan transport diam tanpa UI error', async () => {
    const timers = createFakeTimers();
    const emissions: string[] = [];
    for (const outcome of ['', 'error'] as const) {
      const controller = new GhostSuggestionController({
        request: async () => {
          if (outcome === 'error') throw new Error('HTTP 401');
          return '';
        },
        onSuggestion: (suggestion) => emissions.push(suggestion),
        setTimer: timers.setTimer,
        clearTimer: timers.clearTimer,
      });
      controller.onValueChange(PREFIX);
      timers.advance(800);
      await flush();
    }
    expect(emissions).toEqual(['', '', '', '']);
  });

  test('Esc, mengetik perubahan apa pun, dan clear membersihkan pratinjau', async () => {
    const timers = createFakeTimers();
    const emissions: Array<{ suggestion: string; snapshot: string }> = [];
    const holder: { resolve: ((value: string) => void) | null } = { resolve: null };
    const controller = new GhostSuggestionController({
      request: () => new Promise<string>((resolve) => { holder.resolve = resolve; }),
      onSuggestion: (suggestion, snapshot) => emissions.push({ suggestion, snapshot }),
      setTimer: timers.setTimer,
      clearTimer: timers.clearTimer,
    });
    controller.onValueChange(PREFIX);
    timers.advance(800);
    holder.resolve?.(SUGGESTION);
    await flush();
    expect(emissions.at(-1)).toEqual({ suggestion: SUGGESTION, snapshot: PREFIX });

    controller.clear(); // Esc / keluar field
    expect(emissions.at(-1)).toEqual({ suggestion: '', snapshot: '' });
    expect(controller.accept(PREFIX, PREFIX.length)).toBeNull();

    controller.onValueChange(PREFIX);
    timers.advance(800);
    holder.resolve?.(SUGGESTION);
    await flush();
    controller.onValueChange(PREFIX + '!'); // mengetik perubahan apa pun
    expect(emissions.at(-1)).toEqual({ suggestion: '', snapshot: PREFIX + '!' });
    expect(controller.accept(PREFIX + '!', PREFIX.length + 1)).toBeNull();
  });

  test('pratinjau teks biasa aria-hidden + tombol Terima saran, tanpa indikator loading/AI', () => {
    const markup = renderToStaticMarkup(
      <GhostSuggestionPreview suggestion={SUGGESTION} onAccept={() => {}} />,
    );
    expect(markup).toContain(SUGGESTION);
    expect(markup).toContain('aria-hidden="true"');
    expect(markup).toContain('Terima saran');
    expect(markup).not.toContain('Memuat saran');
    expect(markup).not.toContain('AI');
    expect(renderToStaticMarkup(<GhostSuggestionPreview suggestion="" onAccept={() => {}} />)).toBe('');
  });

  test('composer create tanpa pratinjau awal & saran tidak masuk nilai field/submit', () => {
    const Harness = () => {
      const form = useForm<{ content: string }>({ defaultValues: { content: PREFIX } });
      return (
        <FormProvider {...form}>
          <PostForm mode="create" submitLabel="Simpan postingan" onSubmit={async () => {}} />
        </FormProvider>
      );
    };
    const markup = renderToStaticMarkup(<Harness />);
    expect(markup).toContain('Konten postingan');
    expect(markup).not.toContain('Terima saran');
    expect(markup).not.toContain('Memuat saran');
    expect(SUGGESTION).not.toBe('');
    expect(markup).not.toContain(SUGGESTION);
    expect(markup).not.toContain('>AI<');
  });
});

describe('cakupan pemasangan & regresi composer/edit', () => {
  test('hanya PostForm mode create yang memasang ghost suggestion; edit & storage bersih', async () => {
    const form = await Bun.file(new URL('../components/posts/PostForm.tsx', import.meta.url)).text();
    expect(form).toContain('useGhostSuggestion(content, mode === \'create\')');
    expect(form).toContain("mode === 'create' ? handleContentKeyDown : undefined");
    expect(form).toContain("mode === 'create' && (");
    expect(form).toContain('<GhostSuggestionPreview');
    expect(form).toContain('form.setValue(\'content\', next');
    expect(form).toContain('form.handleSubmit(handleSubmit)');
    const postsPage = await Bun.file(new URL('../pages/PostsPage.tsx', import.meta.url)).text();
    expect(postsPage).toContain('mode="create"');
    for (const file of [
      '../api/ai-suggest.ts', '../api/ghost-suggestion.ts',
      '../hooks/use-ghost-suggestion.ts', '../components/posts/GhostSuggestionPreview.tsx',
    ]) {
      const text = await Bun.file(new URL(file, import.meta.url)).text();
      expect(text).not.toContain('localStorage');
      expect(text).not.toContain('sessionStorage');
      expect(text).not.toContain('console.');
      expect(text).not.toContain('dangerously' + 'SetInnerHTML');
    }
  });
});
