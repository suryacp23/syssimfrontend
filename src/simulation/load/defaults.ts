/** Processing time (ms) of a node whose own setting is empty. */
export const DEFAULT_PROCESSING_MS: Record<string, number> = {
  client: 0,
  api: 15,
  database: 50,
  redis: 2,
  kafka: 5,
  queue: 5,
  loadBalancer: 1,
  cdn: 5,
};

/** Travel time (ms) of an edge whose own setting is empty: slow enough to watch the dots move. */
export const DEFAULT_EDGE_LATENCY_MS = 400;

/** Cache hit rate (%) of a Redis or CDN node whose own setting is empty. */
export const DEFAULT_CACHE_HIT_RATE = 80;

/** A saved number setting, or the default when it is missing or not a valid number. */
export function numberSetting(value: unknown, fallback: number): number {
  const n = value === '' || value == null ? NaN : Number(value);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
}
