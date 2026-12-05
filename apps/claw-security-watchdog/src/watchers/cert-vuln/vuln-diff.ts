import type { VulnFinding } from './types.js';

/**
 * Separates newly-seen critical/high findings from ones already recorded in
 * the baseline, so a run reports only what changed instead of re-alerting on
 * the same known issue every time it scans.
 */
export function diffAgainstBaseline(
  findings: readonly VulnFinding[],
  knownKeys: ReadonlySet<string>,
): VulnFinding[] {
  return findings.filter((finding) => !knownKeys.has(finding.key));
}
