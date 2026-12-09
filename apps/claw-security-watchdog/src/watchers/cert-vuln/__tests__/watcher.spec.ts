import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  runCertCheck,
  runVulnScan,
  startCertVulnWatcher,
  type CertVulnWatcherDeps,
} from '../watcher.js';

import type {
  CertExpiryCheck,
  CertExpiryFetcher,
  VulnBaselineRepository,
  VulnFinding,
  VulnScanner,
  WatchdogEventRepository,
  WatchdogEventSummary,
} from '../types.js';

// `../watcher.js` is a normal static import below, and ES module imports always
// evaluate before any other top-level statement in this file — including a plain
// `const` — so the mock function the factory below closes over must come from
// `vi.hoisted`, which is hoisted together with `vi.mock` itself.
const { emitWatchdogEventMock } = vi.hoisted(() => ({ emitWatchdogEventMock: vi.fn() }));

vi.mock('../../../shared/event-bus.js', () => ({
  emitWatchdogEvent: emitWatchdogEventMock,
}));

class FakeCertExpiryFetcher implements CertExpiryFetcher {
  constructor(private readonly checks: Record<string, CertExpiryCheck>) {}

  async fetchExpiry(domain: string): Promise<CertExpiryCheck> {
    const check = this.checks[domain];
    if (!check) throw new Error(`no fake check configured for ${domain}`);
    return check;
  }
}

class FakeVulnScanner implements VulnScanner {
  readonly name = 'fake';

  constructor(private readonly findings: VulnFinding[]) {}

  async scan(): Promise<VulnFinding[]> {
    return this.findings;
  }
}

class FakeVulnBaselineRepository implements VulnBaselineRepository {
  private readonly known: Set<string>;

  constructor(initiallyKnown: string[] = []) {
    this.known = new Set(initiallyKnown);
  }

  async loadKnownKeys(): Promise<ReadonlySet<string>> {
    return new Set(this.known);
  }

  async recordNewFindings(findings: readonly VulnFinding[]): Promise<void> {
    for (const finding of findings) this.known.add(finding.key);
  }
}

class FakeWatchdogEventRepository implements WatchdogEventRepository {
  readonly findRecent;

  constructor(events: WatchdogEventSummary[] = []) {
    this.findRecent = vi.fn(async (): Promise<WatchdogEventSummary[]> => events);
  }
}

function finding(overrides: Partial<VulnFinding> = {}): VulnFinding {
  return {
    key: 'GHSA-1:some-dep',
    advisoryId: 'GHSA-1',
    packageName: 'some-dep',
    severity: 'high',
    summary: 'some-dep has a high advisory',
    service: 'claw-chat-service',
    ...overrides,
  };
}

function baseDeps(overrides: Partial<CertVulnWatcherDeps> = {}): CertVulnWatcherDeps {
  return {
    config: {
      monitoredDomains: [],
      certCheckIntervalMs: 60_000,
      vulnScanIntervalMs: 60_000,
      exploitCorrelationWindowMs: 60 * 60_000,
    },
    certExpiryFetcher: new FakeCertExpiryFetcher({}),
    vulnScanner: new FakeVulnScanner([]),
    baselineRepository: new FakeVulnBaselineRepository(),
    eventRepository: new FakeWatchdogEventRepository(),
    now: (): Date => new Date('2026-12-05T00:00:00.000Z'),
    ...overrides,
  };
}

beforeEach(() => {
  emitWatchdogEventMock.mockReset();
});

describe('runCertCheck', () => {
  it('emits a cert event only for domains at/past a warning threshold', async () => {
    const now = new Date('2026-12-05T00:00:00.000Z');
    const deps = baseDeps({
      config: {
        monitoredDomains: ['soon.example.com', 'fine.example.com'],
        certCheckIntervalMs: 60_000,
        vulnScanIntervalMs: 60_000,
        exploitCorrelationWindowMs: 60 * 60_000,
      },
      certExpiryFetcher: new FakeCertExpiryFetcher({
        'soon.example.com': {
          domain: 'soon.example.com',
          expiresAt: new Date('2026-12-10T00:00:00.000Z'),
          checkedAt: now,
        },
        'fine.example.com': {
          domain: 'fine.example.com',
          expiresAt: new Date('2027-06-01T00:00:00.000Z'),
          checkedAt: now,
        },
      }),
      now: (): Date => now,
    });

    await runCertCheck(deps);

    expect(emitWatchdogEventMock).toHaveBeenCalledTimes(1);
    const [emitted] = emitWatchdogEventMock.mock.calls[0] as [
      { domain: string; source: string; severity: string; rawEvidence: { kind: string } },
    ];
    expect(emitted.rawEvidence.kind).toBe('tls-cert-expiring-soon');
    expect(emitted.domain).toBe('cert');
    expect(emitted.source).toBe('soon.example.com');
    expect(emitted.severity).toBe('suspicious');
  });
});

describe('event kinds', () => {
  it('names an expired certificate, an unreadable one and a new vulnerability', async () => {
    const now = new Date('2026-12-05T00:00:00.000Z');
    await runCertCheck(
      baseDeps({
        config: { ...baseDeps().config, monitoredDomains: ['old.example.com', 'gone.example.com'] },
        certExpiryFetcher: new FakeCertExpiryFetcher({
          'old.example.com': {
            domain: 'old.example.com',
            expiresAt: new Date('2026-12-01T00:00:00.000Z'),
            checkedAt: now,
          },
          'gone.example.com': {
            domain: 'gone.example.com',
            expiresAt: null,
            checkedAt: now,
            error: 'refused',
          },
        }),
      }),
    );
    await runVulnScan(baseDeps({ vulnScanner: new FakeVulnScanner([finding()]) }));
    const kinds = emitWatchdogEventMock.mock.calls.map(
      ([event]) => (event as { rawEvidence: { kind: string } }).rawEvidence.kind,
    );
    expect(kinds).toEqual(['tls-cert-expired', 'tls-cert-unreadable', 'new-vulnerability']);
  });
});

describe('runVulnScan', () => {
  it('alerts only on findings new since the last baseline, and records them', async () => {
    const known = finding({ key: 'GHSA-known:known-dep', packageName: 'known-dep' });
    const brandNew = finding({ key: 'GHSA-new:new-dep', packageName: 'new-dep' });
    const baselineRepository = new FakeVulnBaselineRepository([known.key]);
    const deps = baseDeps({
      vulnScanner: new FakeVulnScanner([known, brandNew]),
      baselineRepository,
    });

    await runVulnScan(deps);

    expect(emitWatchdogEventMock).toHaveBeenCalledTimes(1);
    const [emitted] = emitWatchdogEventMock.mock.calls[0] as [{ domain: string; source: string }];
    expect(emitted.domain).toBe('vuln');
    expect(emitted.source).toBe(brandNew.service);

    const knownAfter = await baselineRepository.loadKnownKeys();
    expect(knownAfter.has(known.key)).toBe(true);
    expect(knownAfter.has(brandNew.key)).toBe(true);
  });

  it('skips the correlation lookup entirely when nothing is new', async () => {
    const known = finding();
    const eventRepository = new FakeWatchdogEventRepository();
    const deps = baseDeps({
      vulnScanner: new FakeVulnScanner([known]),
      baselineRepository: new FakeVulnBaselineRepository([known.key]),
      eventRepository,
    });

    await runVulnScan(deps);

    expect(emitWatchdogEventMock).not.toHaveBeenCalled();
    expect(eventRepository.findRecent).not.toHaveBeenCalled();
  });

  it('escalates to confirmed-threat when a new finding correlates with recent suspicious activity on the same service', async () => {
    const newFinding = finding({ service: 'claw-chat-service' });
    const correlatingEvent: WatchdogEventSummary = {
      domain: 'nginx',
      severity: 'confirmed-threat',
      source: 'claw-chat-service',
      detectedAt: '2026-12-05T00:00:00.000Z',
      summary: 'anomalous admin access on claw-chat-service',
    };
    const deps = baseDeps({
      vulnScanner: new FakeVulnScanner([newFinding]),
      eventRepository: new FakeWatchdogEventRepository([correlatingEvent]),
    });

    await runVulnScan(deps);

    expect(emitWatchdogEventMock).toHaveBeenCalledTimes(1);
    const [emitted] = emitWatchdogEventMock.mock.calls[0] as [
      { severity: string; summary: string },
    ];
    expect(emitted.severity).toBe('confirmed-threat');
    expect(emitted.summary).toContain('actively exploited');
  });
});

describe('startCertVulnWatcher', () => {
  it('a scanner that throws is logged and never escapes as an unhandled rejection', async () => {
    const unhandled = vi.fn();
    process.on('unhandledRejection', unhandled);
    const failing: VulnScanner = {
      name: 'failing',
      scan: async (): Promise<VulnFinding[]> => {
        throw new Error('spawn npm ENOENT');
      },
    };
    const handle = startCertVulnWatcher(baseDeps({ vulnScanner: failing }));

    await new Promise((resolve) => setTimeout(resolve, 20));
    handle.stop();
    process.off('unhandledRejection', unhandled);

    expect(unhandled).not.toHaveBeenCalled();
  });
});
