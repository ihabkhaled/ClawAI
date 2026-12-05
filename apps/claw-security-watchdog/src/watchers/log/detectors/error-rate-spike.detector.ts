import type { DetectorFinding } from '../types';
import type { LogWatcherConfig } from '../config';

type ErrorRateConfig = Pick<
  LogWatcherConfig,
  | 'errorRateSpikeWindowMs'
  | 'errorRateSpikeBaselineWindowMs'
  | 'errorRateSpikeMinCount'
  | 'errorRateSpikeMultiplier'
>;

/**
 * Compares the error-log volume in a short, recent window against the
 * rolling baseline rate over a much longer window, per source (file path).
 * Fires 'suspicious' once the recent window both clears an absolute floor
 * (`errorRateSpikeMinCount`, so a quiet service with 1 baseline error/hour
 * does not trip on 2 errors) and multiplies the baseline's per-window rate
 * by `errorRateSpikeMultiplier`.
 */
export class ErrorRateSpikeDetector {
  private readonly timestampsBySource = new Map<string, number[]>();

  constructor(private readonly config: ErrorRateConfig) {}

  observeError(sourceKey: string, atMs: number): DetectorFinding | null {
    const baselineStart = atMs - this.config.errorRateSpikeBaselineWindowMs;
    const existing = this.timestampsBySource.get(sourceKey) ?? [];
    const withinBaseline = existing.filter((t) => t >= baselineStart);
    withinBaseline.push(atMs);
    this.timestampsBySource.set(sourceKey, withinBaseline);

    const recentWindowStart = atMs - this.config.errorRateSpikeWindowMs;
    const recentCount = withinBaseline.filter((t) => t >= recentWindowStart).length;
    const olderCount = withinBaseline.length - recentCount;

    const olderSpanMs = Math.max(
      this.config.errorRateSpikeBaselineWindowMs - this.config.errorRateSpikeWindowMs,
      this.config.errorRateSpikeWindowMs,
    );
    const olderWindows = olderSpanMs / this.config.errorRateSpikeWindowMs;
    const baselinePerWindow = olderCount / olderWindows;

    if (recentCount < this.config.errorRateSpikeMinCount) return null;
    if (recentCount < baselinePerWindow * this.config.errorRateSpikeMultiplier) return null;

    return {
      severity: 'suspicious',
      kind: 'error-rate-spike',
      source: sourceKey,
      summary: `Error rate spike on "${sourceKey}": ${recentCount} errors in ${this.config.errorRateSpikeWindowMs}ms vs. a baseline of ~${baselinePerWindow.toFixed(2)} per window`,
      evidence: {
        recentCount,
        baselinePerWindow,
        windowMs: this.config.errorRateSpikeWindowMs,
        baselineWindowMs: this.config.errorRateSpikeBaselineWindowMs,
      },
    };
  }
}
