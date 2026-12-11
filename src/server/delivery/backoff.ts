export const BASE_BACKOFF_MS = 5_000; // 5 seconds
export const MAX_BACKOFF_MS = 3_600_000; // 1 hour

export function backoffCapMs(attempt: number): number {
  if (!Number.isInteger(attempt) || attempt < 1) {
    throw new RangeError(`attempt must be a positive integer, got ${attempt}`);
  }

  const exponent = attempt - 1;
  return Math.min(MAX_BACKOFF_MS, BASE_BACKOFF_MS * 2 ** exponent);
}

export function computeBackoffMs(
  attempt: number,
  rng: () => number = Math.random,
): number {
  const cap = backoffCapMs(attempt);
  const raw = rng();
  const sample = Number.isFinite(raw) ? Math.min(1, Math.max(0, raw)) : 0;
  return Math.floor(sample * cap);
}
