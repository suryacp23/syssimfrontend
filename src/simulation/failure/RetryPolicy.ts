const BASE_DELAY_MS = 100;

/**
 * Wait before retry number `attempt` (1, 2, ...): 100, 200, 400 ms and so on. A random half of
 * it is jitter, so requests that failed together do not all come back together.
 */
export function getBackoffMs(attempt: number, random: number): number {
  const full = BASE_DELAY_MS * Math.pow(2, attempt - 1);
  return Math.round(full / 2 + (full / 2) * random);
}
