import type { DetectorFinding } from '../types';
import type { LogWatcherConfig } from '../config';

/**
 * Tracks repeated auth failures (sshd "Failed password", future providers)
 * per source (IP, falling back to username/host) in a sliding window.
 *
 * - N-or-more failures inside the window from one source: 'suspicious'.
 * - A successful auth from that same source while the burst is still live:
 *   'confirmed-threat' — a brute-force/credential-stuffing attempt that
 *   appears to have succeeded is a second, independent signal on top of the
 *   failure volume alone.
 */
export class AuthFailureBurstDetector {
  private readonly failuresBySource = new Map<string, number[]>();

  constructor(
    private readonly config: Pick<
      LogWatcherConfig,
      'authFailureBurstThreshold' | 'authFailureBurstWindowMs'
    >,
  ) {}

  observeAuthFailure(sourceKey: string, atMs: number): DetectorFinding | null {
    const recent = this.recentFailures(sourceKey, atMs);
    recent.push(atMs);
    this.failuresBySource.set(sourceKey, recent);

    if (recent.length < this.config.authFailureBurstThreshold) return null;

    return {
      severity: 'suspicious',
      kind: 'auth-failure-burst',
      source: sourceKey,
      summary: `${recent.length} auth failures from "${sourceKey}" within ${this.config.authFailureBurstWindowMs}ms`,
      evidence: {
        count: recent.length,
        windowMs: this.config.authFailureBurstWindowMs,
        timestamps: [...recent],
      },
    };
  }

  observeAuthSuccess(sourceKey: string, atMs: number): DetectorFinding | null {
    const recent = this.recentFailures(sourceKey, atMs);
    this.failuresBySource.set(sourceKey, recent);

    if (recent.length < this.config.authFailureBurstThreshold) return null;

    return {
      severity: 'confirmed-threat',
      kind: 'auth-failure-burst-then-success',
      source: sourceKey,
      summary: `Successful auth from "${sourceKey}" immediately after ${recent.length} failures within ${this.config.authFailureBurstWindowMs}ms`,
      evidence: {
        failureCount: recent.length,
        windowMs: this.config.authFailureBurstWindowMs,
        failureTimestamps: [...recent],
      },
    };
  }

  private recentFailures(sourceKey: string, atMs: number): number[] {
    const windowStart = atMs - this.config.authFailureBurstWindowMs;
    const existing = this.failuresBySource.get(sourceKey) ?? [];
    return existing.filter((t) => t >= windowStart);
  }
}
