/**
 * Tracks timestamped events per source (IP/addr) and reports when a source
 * crosses a count threshold within a sliding window. Shared by the
 * unauthenticated-Redis-attempt detector and the Mongo-auth-failure
 * detector — both are "N-within-window from one source" checks.
 */
export class BurstTracker {
  private readonly bySource = new Map<string, number[]>();

  constructor(
    private readonly thresholdCount: number,
    private readonly windowMs: number,
  ) {}

  /**
   * Records one event for `source` at `timestamp`. Returns true the moment
   * the threshold is crossed within the window (fires once per crossing,
   * not on every subsequent event — callers evaluate a full poll batch and
   * de-dupe findings by source+kind downstream anyway, but this keeps a
   * single long burst from re-firing on every sample).
   */
  record(source: string, timestamp: Date): { count: number; crossedThreshold: boolean } {
    const times = this.bySource.get(source) ?? [];
    const cutoff = timestamp.getTime() - this.windowMs;
    const kept = times.filter((t) => t > cutoff);
    kept.push(timestamp.getTime());
    this.bySource.set(source, kept);
    const count = kept.length;
    return { count, crossedThreshold: count === this.thresholdCount };
  }

  reset(): void {
    this.bySource.clear();
  }
}
