import { AppError } from '@penglaris/domain';
import type { PostState } from '@penglaris/db';

/**
 * Transisi yang diizinkan dari sisi pengguna; PUBLISHED/PUBLISHING adalah
 * transisi worker/publisher (posts.service.ts:1421-1455, :2139-2161).
 */
const ALLOWED_TRANSITIONS: Record<PostState, ReadonlyArray<PostState>> = {
  DRAFT: ['DRAFT', 'QUEUE'],
  QUEUE: ['QUEUE', 'DRAFT'],
  ERROR: ['ERROR', 'QUEUE'],
  PUBLISHED: ['PUBLISHED'],
  PUBLISHING: ['PUBLISHING'],
};

const INVALID_TRANSITION_MESSAGE =
  'Perubahan status postingan tidak diizinkan. Periksa kembali status saat ini.';

export function assertTransition(from: PostState, to: PostState): void {
  if (!ALLOWED_TRANSITIONS[from].includes(to)) {
    throw new AppError(400, 'VALIDATION_ERROR', INVALID_TRANSITION_MESSAGE);
  }
}

/** `draft` → DRAFT, `schedule`/`now` → QUEUE (posts.repository.ts:826-831). */
export function initialState(kind?: 'draft' | 'schedule'): PostState {
  return kind === 'draft' ? 'DRAFT' : 'QUEUE';
}

/** Tidak boleh menjadwalkan di masa lalu (posts.service.ts:1251-1261). */
export function assertSchedulableDate(date: Date, state: PostState): void {
  if (state === 'QUEUE' && date.getTime() < Date.now()) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Waktu jadwal tidak boleh di masa lalu.');
  }
}
