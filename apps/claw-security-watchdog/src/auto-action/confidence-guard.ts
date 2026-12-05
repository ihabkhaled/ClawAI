/**
 * The gate standing between "AI-analysis said auto-act" and "a real action
 * actually runs". This is deliberately conservative: a single low-confidence
 * signal — exactly the shape of a crafted event an attacker would feed the
 * watchdog to frame a legitimate admin IP or trip a false shutdown — must
 * never pass. Only a high-confidence verdict that is ALSO independently
 * corroborated by more than one watcher domain, recently, is allowed
 * through.
 */
import type { WatchdogEventRecord, WatchdogFindingDocument } from './types';

/** Minimum AI-analysis confidence required before a real action is even considered. */
export const MIN_CONFIDENCE = 0.9;

/** Minimum number of distinct watcher domains that must have independently flagged the same source. */
export const CORRELATION_MIN_DOMAINS = 2;

/** Default lookback window used to pull candidate correlating events, in ms. */
export const DEFAULT_CORRELATION_WINDOW_MS = 5 * 60_000;

export interface AutoActionGuardResult {
  passed: boolean;
  /** Present when `passed` is false; human-readable, goes straight into the audit log. */
  reason?: string;
  /** Distinct watcher domains (from `recentEvents`) that correlate on the finding's source. */
  correlatedDomains: string[];
  /** Ids of the specific events used to establish correlation, for audit completeness. */
  correlatedEventIds: string[];
}

export interface AutoActionGuardInput {
  finding: WatchdogFindingDocument;
  /**
   * Candidate events to correlate against. Callers fetch these from the
   * `watchdog_events` collection (via {@link WatchdogEventsRepository})
   * scoped to `finding.source` and a time window ending at `now` — this
   * function re-filters by time defensively rather than trusting the
   * caller's query was correct.
   */
  recentEvents: WatchdogEventRecord[];
  now: Date;
  correlationWindowMs?: number;
}

/**
 * Returns whether a finding clears the bar for a real auto-action:
 * confidence >= {@link MIN_CONFIDENCE} AND at least
 * {@link CORRELATION_MIN_DOMAINS} independent watcher domains saw the same
 * `source` within the correlation window. Confidence alone is never
 * sufficient — a single watcher making one high-confidence but wrong call is
 * exactly the failure mode this guard exists to stop.
 */
export function checkAutoActionGuard(input: AutoActionGuardInput): AutoActionGuardResult {
  const { finding, now } = input;
  const windowMs = input.correlationWindowMs ?? DEFAULT_CORRELATION_WINDOW_MS;

  if (!Number.isFinite(finding.confidence) || finding.confidence < MIN_CONFIDENCE) {
    return {
      passed: false,
      reason: `confidence ${finding.confidence} is below the required minimum of ${MIN_CONFIDENCE}`,
      correlatedDomains: [],
      correlatedEventIds: [],
    };
  }

  const windowStart = now.getTime() - windowMs;
  const correlating = input.recentEvents.filter(
    (event) =>
      event.source === finding.source &&
      event.detectedAt.getTime() >= windowStart &&
      event.detectedAt.getTime() <= now.getTime(),
  );

  const correlatedDomains = [...new Set(correlating.map((event) => event.domain))];
  const correlatedEventIds = correlating.map((event) => event.id);

  if (correlatedDomains.length < CORRELATION_MIN_DOMAINS) {
    return {
      passed: false,
      reason: `only ${correlatedDomains.length} independent watcher domain(s) (${correlatedDomains.join(', ') || 'none'}) correlated on source "${finding.source}" within ${windowMs}ms; need >= ${CORRELATION_MIN_DOMAINS}`,
      correlatedDomains,
      correlatedEventIds,
    };
  }

  return { passed: true, correlatedDomains, correlatedEventIds };
}
