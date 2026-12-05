/**
 * Rolling mean/stddev tracker for one numeric metric (CPU%, memory bytes, ...)
 * of one container. Deliberately dumb (no EWMA, no persistence) — it only
 * needs to answer "is this reading far outside what we've recently seen".
 */
export class RollingBaseline {
  private readonly samples: number[] = [];

  constructor(private readonly maxSamples: number) {}

  get sampleCount(): number {
    return this.samples.length;
  }

  get mean(): number {
    if (this.samples.length === 0) return 0;
    return this.samples.reduce((sum, value) => sum + value, 0) / this.samples.length;
  }

  get stddev(): number {
    if (this.samples.length < 2) return 0;
    const mean = this.mean;
    const variance =
      this.samples.reduce((sum, value) => sum + (value - mean) ** 2, 0) / this.samples.length;
    return Math.sqrt(variance);
  }

  /** Records a new sample, dropping the oldest once at capacity. */
  record(value: number): void {
    this.samples.push(value);
    if (this.samples.length > this.maxSamples) {
      this.samples.shift();
    }
  }
}

/**
 * Tracks each container's Docker-reported `restartCount` across polls so
 * the watcher can tell "restarted a few times over the last hour" (normal
 * deploy/recreate noise) apart from "restarted N times in the last few
 * minutes" (a crash loop).
 */
export class RestartTracker {
  private readonly lastRestartCount = new Map<string, number>();
  private readonly restartTimestamps = new Map<string, number[]>();

  /**
   * Records the current `restartCount` reading for a container and returns
   * how many restarts have landed within `windowMs` of `now` (inclusive of
   * ones recorded on this call).
   */
  recordAndCountInWindow(
    containerId: string,
    restartCount: number,
    now: number,
    windowMs: number,
  ): number {
    const previous = this.lastRestartCount.get(containerId);
    this.lastRestartCount.set(containerId, restartCount);

    const timestamps = this.restartTimestamps.get(containerId) ?? [];
    if (previous !== undefined && restartCount > previous) {
      const newRestarts = restartCount - previous;
      for (let i = 0; i < newRestarts; i += 1) {
        timestamps.push(now);
      }
    }

    const cutoff = now - windowMs;
    const kept = timestamps.filter((timestamp) => timestamp >= cutoff);
    this.restartTimestamps.set(containerId, kept);
    return kept.length;
  }

  /** Drops tracking state for a container that is no longer present (removed/recreated with a new ID). */
  forget(containerId: string): void {
    this.lastRestartCount.delete(containerId);
    this.restartTimestamps.delete(containerId);
  }
}
