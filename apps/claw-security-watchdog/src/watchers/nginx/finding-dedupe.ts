import type { NginxFinding } from './types';

/** An unchanged condition is re-announced at most this often. */
export const REEMIT_AFTER_MS = 6 * 60 * 60 * 1000;

interface Seen {
  fingerprint: string;
  emittedAt: number;
}

/** Evidence fields that identify a condition; counters and day-counts are left out on purpose. */
const IDENTITY_EVIDENCE_KEYS = ['committedHash', 'runningHash', 'unavailableSide', 'reason'];

function fingerprintOf(finding: NginxFinding): string {
  const evidence = new Map(Object.entries(finding.evidence));
  const identity = IDENTITY_EVIDENCE_KEYS.map((key) => String(evidence.get(key) ?? '')).join('|');
  return [finding.severity, finding.kind, finding.source, identity].join('|');
}

/**
 * Emit on change, plus a re-emit at most every `REEMIT_AFTER_MS` while the condition is
 * unchanged. Keyed per checked subject (one config file, the TLS cert); `clear` when the
 * subject is healthy again so a later recurrence is announced.
 */
export class FindingDedupe {
  private readonly seen = new Map<string, Seen>();

  shouldEmit(key: string, finding: NginxFinding, nowMs: number): boolean {
    const fingerprint = fingerprintOf(finding);
    const previous = this.seen.get(key);
    const unchanged = previous?.fingerprint === fingerprint;
    if (previous && unchanged && nowMs - previous.emittedAt < REEMIT_AFTER_MS) {
      return false;
    }
    this.seen.set(key, { fingerprint, emittedAt: nowMs });
    return true;
  }

  clear(key: string): void {
    this.seen.delete(key);
  }
}
