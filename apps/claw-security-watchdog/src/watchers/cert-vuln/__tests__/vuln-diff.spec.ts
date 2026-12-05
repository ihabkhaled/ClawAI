import { describe, expect, it } from 'vitest';

import { diffAgainstBaseline } from '../vuln-diff.js';

import type { VulnFinding } from '../types.js';

function finding(overrides: Partial<VulnFinding> = {}): VulnFinding {
  return {
    key: 'GHSA-1:left-pad',
    advisoryId: 'GHSA-1',
    packageName: 'left-pad',
    severity: 'high',
    summary: 'left-pad has a high advisory',
    service: 'claw-security-watchdog',
    ...overrides,
  };
}

describe('diffAgainstBaseline', () => {
  it('reports every finding as new when the baseline is empty', () => {
    const findings = [
      finding(),
      finding({ key: 'GHSA-2:leftish-pad', packageName: 'leftish-pad' }),
    ];
    expect(diffAgainstBaseline(findings, new Set())).toEqual(findings);
  });

  it('never re-reports a finding already in the baseline', () => {
    const known = finding();
    const alsoKnown = finding({ key: 'GHSA-2:leftish-pad', packageName: 'leftish-pad' });
    const knownKeys = new Set([known.key, alsoKnown.key]);
    expect(diffAgainstBaseline([known, alsoKnown], knownKeys)).toEqual([]);
  });

  it('reports only the findings not already in the baseline, keeping known ones out', () => {
    const known = finding();
    const brandNew = finding({ key: 'GHSA-3:new-pkg', packageName: 'new-pkg' });
    const knownKeys = new Set([known.key]);
    expect(diffAgainstBaseline([known, brandNew], knownKeys)).toEqual([brandNew]);
  });
});
