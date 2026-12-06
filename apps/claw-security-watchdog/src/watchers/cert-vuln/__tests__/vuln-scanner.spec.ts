import { describe, expect, it } from 'vitest';

import {
  findingsFromNpmAudit,
  findingsFromOsvScanner,
  UnavailableVulnScanner,
} from '../vuln-scanner.js';

describe('findingsFromNpmAudit', () => {
  it('keeps only critical/high advisories and normalizes them', () => {
    const report = {
      vulnerabilities: {
        'left-pad': {
          severity: 'high',
          via: [{ title: 'Prototype pollution', url: 'https://github.com/advisories/GHSA-1' }],
        },
        lodash: {
          severity: 'moderate',
          via: [{ title: 'Something minor', url: 'https://github.com/advisories/GHSA-2' }],
        },
        'through-dep': {
          severity: 'critical',
          via: ['left-pad'],
        },
      },
    };
    const findings = findingsFromNpmAudit(report, 'claw-security-watchdog');
    expect(findings).toHaveLength(2);
    const leftPad = findings.find((finding) => finding.packageName === 'left-pad');
    expect(leftPad?.severity).toBe('high');
    expect(leftPad?.advisoryId).toBe('https://github.com/advisories/GHSA-1');
    expect(leftPad?.key).toBe('https://github.com/advisories/GHSA-1:left-pad');
    const throughDep = findings.find((finding) => finding.packageName === 'through-dep');
    expect(throughDep?.severity).toBe('critical');
    expect(throughDep?.summary).toBe('through-dep has a critical advisory');
  });

  it('returns nothing for a report with no vulnerabilities field', () => {
    expect(findingsFromNpmAudit({}, 'claw-security-watchdog')).toEqual([]);
  });
});

describe('findingsFromOsvScanner', () => {
  it('keeps only critical/high advisories by group max_severity', () => {
    const report = {
      results: [
        {
          packages: [
            {
              package: { name: 'left-pad' },
              vulnerabilities: [{ id: 'GHSA-1' }],
              groups: [{ ids: ['GHSA-1'], max_severity: '8.5' }],
            },
            {
              package: { name: 'lodash' },
              vulnerabilities: [{ id: 'GHSA-2' }],
              groups: [{ ids: ['GHSA-2'], max_severity: '3.0' }],
            },
          ],
        },
      ],
    };
    const findings = findingsFromOsvScanner(report, 'claw-security-watchdog');
    expect(findings).toHaveLength(1);
    expect(findings[0]?.packageName).toBe('left-pad');
    expect(findings[0]?.severity).toBe('high');
    expect(findings[0]?.key).toBe('GHSA-1:left-pad');
  });

  it('returns nothing for a report with no results', () => {
    expect(findingsFromOsvScanner({}, 'claw-security-watchdog')).toEqual([]);
  });
});

describe('UnavailableVulnScanner', () => {
  it('reports nothing when no auditor is installed, instead of failing every pass', async () => {
    await expect(new UnavailableVulnScanner().scan()).resolves.toEqual([]);
  });
});
