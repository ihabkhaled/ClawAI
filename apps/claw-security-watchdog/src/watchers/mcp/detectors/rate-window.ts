/**
 * Sliding-window counting shared by the spike, denied-burst and registration detectors. Keeps the
 * per-key timestamp lists inside `store` trimmed to the window, and reports a key at most once per
 * window so one burst is one finding rather than one per poll.
 */
export interface RateHit {
  key: string;
  count: number;
}

export function recordAndCheck(
  store: Map<string, number[]>,
  lastFlaggedAt: Map<string, number>,
  flagPrefix: string,
  keys: string[],
  at: number,
  threshold: number,
  windowMs: number,
): RateHit[] {
  const hits: RateHit[] = [];
  for (const key of keys) {
    const timestamps = store.get(key) ?? [];
    timestamps.push(at);
    const recent = timestamps.filter((timestamp) => timestamp >= at - windowMs);
    store.set(key, recent);
    if (recent.length <= threshold) continue;
    const flagKey = `${flagPrefix}:${key}`;
    const last = lastFlaggedAt.get(flagKey);
    if (last !== undefined && at - last < windowMs) continue;
    lastFlaggedAt.set(flagKey, at);
    hits.push({ key, count: recent.length });
  }
  return hits;
}
