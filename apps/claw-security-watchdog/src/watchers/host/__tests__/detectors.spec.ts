import { describe, expect, it } from 'vitest';

import { detectHostFindings, detectNewLogins, loginKey } from '../detectors';
import { parseHostSnapshot } from '../parse';

const thresholds = {
  diskMediumPercent: 85,
  diskHighPercent: 95,
  memoryPercent: 90,
  loadPerCpuFactor: 2,
};

export function hostJson(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    collectedAt: '2026-12-06T11:59:50Z',
    collectorVersion: '1',
    disk: [{ mount: '/', usedPercent: 40 }],
    memory: { usedPercent: 50 },
    load: [0.5, 0.6, 0.7],
    cpuCount: 4,
    failedUnits: [],
    rebootRequired: false,
    securityUpdates: 0,
    uptimeSeconds: 1000,
    loggedInUsers: [],
    ...overrides,
  };
}

function run(overrides: Record<string, unknown>, known: string[] = []) {
  return detectHostFindings(parseHostSnapshot(hostJson(overrides)), thresholds, new Set(known));
}

describe('host detectors (pure)', () => {
  it('a healthy host has no findings', () => {
    expect(run({})).toEqual([]);
  });

  it('disk: 85 is medium, 95 is high, one per mount', () => {
    const found = run({
      disk: [
        { mount: '/', usedPercent: 84 },
        { mount: '/srv', usedPercent: 85 },
        { mount: '/var', usedPercent: 96 },
      ],
    });
    expect(found.map((f) => [f.evidence['mount'], f.level, f.severity])).toEqual([
      ['/srv', 'medium', 'suspicious'],
      ['/var', 'high', 'confirmed-threat'],
    ]);
  });

  it('memory at 90 percent, load 5m above cpuCount * 2', () => {
    expect(run({ memory: { usedPercent: 89 } })).toEqual([]);
    expect(run({ memory: { usedPercent: 90 } })[0]?.kind).toBe('host-memory-high');
    expect(run({ load: [9, 8, 1], cpuCount: 4 })).toEqual([]);
    expect(run({ load: [1, 8.5, 1], cpuCount: 4 })[0]?.kind).toBe('host-load-high');
  });

  it('failed units, reboot required, pending security updates', () => {
    const kinds = run({
      failedUnits: ['b.service', 'a.service'],
      rebootRequired: true,
      securityUpdates: 3,
    }).map((f) => [f.kind, f.level]);
    expect(kinds).toEqual([
      ['host-failed-units', 'medium'],
      ['host-reboot-required', 'low'],
      ['host-security-updates', 'low'],
    ]);
  });

  it('flags only logins whose user@source is new, once per source', () => {
    const snapshot = parseHostSnapshot(
      hostJson({
        loggedInUsers: [
          { user: 'deploy', from: '203.0.113.9' },
          { user: 'deploy', from: '203.0.113.9' },
          { user: 'root', from: '198.51.100.4' },
        ],
      }),
    );
    const found = detectNewLogins(snapshot, new Set([loginKey('deploy', '203.0.113.9')]));
    expect(found).toHaveLength(1);
    expect(found[0]?.summary).toBe(
      'ssh login from 198.51.100.4 as root (first time this source is seen).',
    );
  });

  it('survives a malformed host.json', () => {
    const snapshot = parseHostSnapshot({ collectedAt: 'x', disk: 'no', load: [1], memory: 3 });
    expect(snapshot).toMatchObject({ disk: [], load: null, memoryUsedPercent: null, cpuCount: 1 });
    expect(detectHostFindings(snapshot, thresholds, new Set())).toEqual([]);
  });
});
