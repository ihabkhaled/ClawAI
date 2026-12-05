import type { WatchdogSeverity } from '../shared/event-bus';

const SEVERITY_RANK: Record<WatchdogSeverity, number> = {
  info: 0,
  suspicious: 1,
  'confirmed-threat': 2,
};

const SUSPICIOUS_RANK = SEVERITY_RANK.suspicious;

/**
 * True for `'suspicious'` and `'confirmed-threat'`, false for `'info'`. The AI-analysis pipeline
 * is wired to run only on events that clear this bar — a plain `'info'` event (e.g. a routine
 * health signal some watcher chose to publish) never reaches a model call.
 */
export function meetsSeverityThreshold(severity: WatchdogSeverity): boolean {
  // `severity` is the closed `WatchdogSeverity` union, never an arbitrary request-derived string.
  // eslint-disable-next-line security/detect-object-injection
  return SEVERITY_RANK[severity] >= SUSPICIOUS_RANK;
}
