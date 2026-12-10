import { setBounded } from '../../bounded-map';
import type { DetectorFinding } from '../types';
import type { LogWatcherConfig } from '../config';

const MAX_TRACKED_SOURCES = 5_000;
/** Failure times kept per source (more only when the threshold is higher). */
const MAX_KEPT_FAILURES = 50;
/** Failure times an event lists as examples. */
const SAMPLE_TIMESTAMPS = 10;

interface Failures {
  times: number[];
  reportedAtMs: number | null;
}

/**
 * Tracks repeated auth failures (sshd "Failed password", future providers)
 * per source (IP, falling back to username/host) in a sliding window.
 *
 * - N-or-more failures inside the window from one source: 'suspicious', once per window.
 * - A successful auth from that same source while the burst is still live:
 *   'confirmed-threat' — a brute-force/credential-stuffing attempt that
 *   appears to have succeeded is a second, independent signal on top of the
 *   failure volume alone.
 */
export class AuthFailureBurstDetector {
  private readonly bySource = new Map<string, Failures>();

  constructor(
    private readonly config: Pick<
      LogWatcherConfig,
      'authFailureBurstThreshold' | 'authFailureBurstWindowMs'
    >,
  ) {}

  observeAuthFailure(sourceKey: string, atMs: number): DetectorFinding | null {
    const { authFailureBurstThreshold: threshold, authFailureBurstWindowMs: windowMs } =
      this.config;
    const times = [...this.recentFailures(sourceKey, atMs), atMs].slice(
      -Math.max(threshold, MAX_KEPT_FAILURES),
    );
    const reported = this.bySource.get(sourceKey)?.reportedAtMs ?? null;
    const report =
      times.length >= threshold && (reported === null || Math.abs(atMs - reported) >= windowMs);
    setBounded(
      this.bySource,
      sourceKey,
      { times, reportedAtMs: report ? atMs : reported },
      MAX_TRACKED_SOURCES,
    );
    if (!report) return null;

    return {
      severity: 'suspicious',
      kind: 'auth-failure-burst',
      outcome: 'refused',
      source: sourceKey,
      summary: `Repeated auth failures from "${sourceKey}" within ${windowMs}ms`,
      evidence: { count: times.length, windowMs, timestamps: times.slice(-SAMPLE_TIMESTAMPS) },
    };
  }

  observeAuthSuccess(sourceKey: string, atMs: number): DetectorFinding | null {
    const recent = this.recentFailures(sourceKey, atMs);
    if (recent.length < this.config.authFailureBurstThreshold) return null;
    // Reported: the same failures do not make every later login a second alarm.
    this.bySource.delete(sourceKey);

    return {
      severity: 'confirmed-threat',
      kind: 'auth-failure-burst-then-success',
      source: sourceKey,
      summary: `Successful auth from "${sourceKey}" immediately after repeated failures within ${this.config.authFailureBurstWindowMs}ms`,
      evidence: {
        failureCount: recent.length,
        windowMs: this.config.authFailureBurstWindowMs,
        failureTimestamps: recent.slice(-SAMPLE_TIMESTAMPS),
      },
    };
  }

  private recentFailures(sourceKey: string, atMs: number): number[] {
    const windowStart = atMs - this.config.authFailureBurstWindowMs;
    return (this.bySource.get(sourceKey)?.times ?? []).filter((t) => t >= windowStart);
  }
}
