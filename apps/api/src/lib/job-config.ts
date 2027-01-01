export const DEFAULT_JOB_INTERVAL_MS = 15_000;
export const DEFAULT_JOB_BATCH_SIZE = 5;

export function isJobsEnabled(): boolean {
  return process.env.JOBS_ENABLED !== 'false';
}

/** Interval tick in-process; minimum 100 ms agar smoke/test bisa mempercepat. */
export function getJobIntervalMs(): number {
  const raw = Number(process.env.JOB_INTERVAL_MS);
  if (!Number.isFinite(raw) || raw < 100) return DEFAULT_JOB_INTERVAL_MS;
  return Math.min(Math.floor(raw), 3_600_000);
}

export function getJobBatchSize(): number {
  const raw = Number(process.env.JOB_BATCH_SIZE);
  if (!Number.isFinite(raw) || raw < 1) return DEFAULT_JOB_BATCH_SIZE;
  return Math.min(Math.floor(raw), 50);
}
