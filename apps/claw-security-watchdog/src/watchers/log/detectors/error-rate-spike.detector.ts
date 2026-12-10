import type { DetectorFinding } from '../types';
import type { LogWatcherConfig } from '../config';

type ErrorRateConfig = Pick<
  LogWatcherConfig,
  | 'errorRateSpikeWindowMs'
  | 'errorRateSpikeBaselineWindowMs'
  | 'errorRateSpikeMinCount'
  | 'errorRateSpikeMultiplier'
>;

/** Errors are counted per slice of the short window, so memory and work do not grow with the traffic. */
const SLICES_PER_WINDOW = 20;

interface SourceErrors {
  /** Errors per time slice, keyed by slice number. */
  slices: Map<number, number>;
  reportedAtMs: number | null;
}

/**
 * Compares the error-log volume in a short, recent window against the
 * rolling baseline rate over a much longer window, per source (file path).
 * Fires 'suspicious' once the recent window both clears an absolute floor
 * (`errorRateSpikeMinCount`, so a quiet service with 1 baseline error/hour
 * does not trip on 2 errors) and multiplies the baseline's per-window rate
 * by `errorRateSpikeMultiplier`. One report per source per baseline window.
 */
export class ErrorRateSpikeDetector {
  private readonly bySource = new Map<string, SourceErrors>();

  constructor(private readonly config: ErrorRateConfig) {}

  observeError(sourceKey: string, atMs: number): DetectorFinding | null {
    const { errorRateSpikeWindowMs: windowMs, errorRateSpikeBaselineWindowMs: baselineMs } =
      this.config;
    const sliceMs = Math.max(1, Math.floor(windowMs / SLICES_PER_WINDOW));
    const source = this.bySource.get(sourceKey) ?? { slices: new Map(), reportedAtMs: null };
    this.bySource.set(sourceKey, source);

    const slice = Math.floor(atMs / sliceMs);
    const known = source.slices.get(slice);
    source.slices.set(slice, (known ?? 0) + 1);
    // Old slices are dropped only when a new one starts: at most once per slice.
    if (known === undefined) this.prune(source, Math.floor((atMs - baselineMs) / sliceMs));

    const recentFrom = Math.floor((atMs - windowMs) / sliceMs);
    let recentCount = 0;
    let olderCount = 0;
    for (const [key, count] of source.slices) {
      if (key >= recentFrom) recentCount += count;
      else olderCount += count;
    }
    const olderWindows = Math.max(baselineMs - windowMs, windowMs) / windowMs;
    const baselinePerWindow = olderCount / olderWindows;

    if (recentCount < this.config.errorRateSpikeMinCount) return null;
    if (recentCount < baselinePerWindow * this.config.errorRateSpikeMultiplier) return null;
    if (source.reportedAtMs !== null && Math.abs(atMs - source.reportedAtMs) < baselineMs) {
      return null;
    }
    source.reportedAtMs = atMs;

    return {
      severity: 'suspicious',
      kind: 'error-rate-spike',
      source: sourceKey,
      // No counts here: the summary is part of what makes two events the same alert.
      summary: `Error rate spike on "${sourceKey}": errors are far above the usual rate`,
      evidence: { recentCount, baselinePerWindow, windowMs, baselineWindowMs: baselineMs },
    };
  }

  private prune(source: SourceErrors, oldest: number): void {
    for (const key of source.slices.keys()) {
      if (key < oldest) source.slices.delete(key);
    }
  }
}
