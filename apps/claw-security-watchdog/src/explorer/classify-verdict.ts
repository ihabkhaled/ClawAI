import { TAMPER_SOURCE } from './severity.constants';
import {
  SUMMARY_VERDICTS,
  VERDICT_KINDS,
  VULNERABILITY_DOMAIN,
  type Verdict,
} from './verdict.constants';

/** The stored fields the verdict reads. */
export interface VerdictInput {
  domain?: string | null;
  source?: string | null;
  /** Stored severity: info | suspicious | confirmed-threat. */
  severity: string;
  summary?: string | null;
  rawEvidence?: Record<string, unknown> | null;
}

const SUMMARY_MATCHERS = SUMMARY_VERDICTS.map((entry) => ({
  verdict: entry.verdict,
  // eslint-disable-next-line security/detect-non-literal-regexp -- built from constants only.
  matchers: entry.patterns.map((pattern) => new RegExp(pattern)),
}));

/** `rawEvidence.kind`, or `detectorKind` for the MCP watcher; empty when neither is a string. */
export function effectiveKind(evidence: Record<string, unknown> | null | undefined): string {
  const value = evidence?.['kind'] ?? evidence?.['detectorKind'] ?? '';
  return typeof value === 'string' ? value : '';
}

/**
 * The one pure verdict rule. First match wins: a known kind (a joined `a+b` kind takes the gravest part);
 * for an event with no kind, its summary; the tamper source; the vulnerability domain; then the severity:
 * an unmapped confirmed threat is an incident, `info` is activity, anything else is an attack signal.
 */
export function classifyVerdict(event: VerdictInput): Verdict {
  const kind = effectiveKind(event.rawEvidence);
  const parts = kind.split('+');
  const byKind = VERDICT_KINDS.find((entry) => parts.some((part) => entry.kinds.includes(part)));
  if (byKind !== undefined) return byKind.verdict;
  if (kind === '') {
    const summary = event.summary ?? '';
    const bySummary = SUMMARY_MATCHERS.find((entry) =>
      entry.matchers.some((matcher) => matcher.test(summary)),
    );
    if (bySummary !== undefined) return bySummary.verdict;
  }
  if (event.source === TAMPER_SOURCE) return 'incident';
  if (event.domain === VULNERABILITY_DOMAIN) return 'posture';
  if (event.severity === 'confirmed-threat') return 'incident';
  return event.severity === 'info' ? 'activity' : 'attack';
}
