/* eslint-disable security/detect-non-literal-fs-filename -- fixtures are written under the test's own temp directory. */
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  getWatcherSnapshot,
  resetWatcherHeartbeatRegistry,
} from '../../../self-protection/watcher-reporter';
import type { WatchdogEvent } from '../../../shared/event-bus';
import { runNetworkCheckOnce, start, stop } from '../index';

const NOW = Date.parse('2026-12-06T12:00:00.000Z');
const FRESH = '2026-12-06T11:59:50.000Z';

interface Fixture {
  listening?: Array<{ proto: string; localAddress: string; port: number }>;
  outbound?: Array<Record<string, unknown>>;
  totalBanned?: number;
}

let dir = '';

async function writeSnapshots(fixture: Fixture, collectedAt = FRESH): Promise<void> {
  await writeFile(
    path.join(dir, 'network.json'),
    JSON.stringify({
      collectedAt,
      collectorVersion: '1.0.0',
      listening: fixture.listening ?? [
        { proto: 'tcp', localAddress: '0.0.0.0', port: 22 },
        { proto: 'tcp', localAddress: '::', port: 443 },
      ],
      establishedCount: 1,
      outbound: fixture.outbound ?? [],
    }),
  );
  await writeFile(
    path.join(dir, 'fail2ban.json'),
    JSON.stringify({
      collectedAt,
      collectorVersion: '1.0.0',
      jails: [
        {
          name: 'claw-nginx-scan',
          currentlyFailed: 0,
          totalFailed: 0,
          currentlyBanned: 0,
          totalBanned: fixture.totalBanned ?? 0,
          bannedIPs: [],
        },
      ],
    }),
  );
}

function heartbeat(): { state: string; reason: string | null } | undefined {
  return getWatcherSnapshot().find((row) => row.name === 'network');
}

async function check(
  publish: (event: WatchdogEvent) => void,
  config: { banSpikeThreshold?: number; monitoredContainers?: string[] } = {},
): Promise<void> {
  await runNetworkCheckOnce({
    collectorDir: dir,
    now: () => NOW,
    publish,
    config,
    resolveHost: async () => [], // never real DNS in a test
  });
}

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'net-collector-'));
  resetWatcherHeartbeatRegistry();
  stop();
});

afterEach(async () => {
  stop();
  await rm(dir, { recursive: true, force: true });
});

describe('runNetworkCheckOnce', () => {
  it('is active and silent when ports are expected and nothing is anomalous', async () => {
    await writeSnapshots({});
    const publish = vi.fn<(event: WatchdogEvent) => void>();
    await check(publish);
    expect(publish).not.toHaveBeenCalled();
    expect(heartbeat()).toMatchObject({ state: 'active', reason: null });
  });

  it('flags a public port outside the allow-list but not a loopback one nor a udp one', async () => {
    await writeSnapshots({
      listening: [
        { proto: 'tcp', localAddress: '0.0.0.0', port: 2224 },
        { proto: 'tcp', localAddress: '127.0.0.54', port: 53 },
        { proto: 'udp', localAddress: '0.0.0.0', port: 5353 },
      ],
    });
    const publish = vi.fn<(event: WatchdogEvent) => void>();
    await check(publish);
    expect(publish).toHaveBeenCalledTimes(1);
    expect(publish.mock.calls[0]?.[0]).toMatchObject({
      domain: 'network',
      severity: 'suspicious',
      summary: 'Unexpected open port 2224',
      rawEvidence: { port: 2224 },
    });
  });

  it('reports a standing open port once, then again only after six hours', async () => {
    await writeSnapshots({ listening: [{ proto: 'tcp', localAddress: '0.0.0.0', port: 2999 }] });
    const publish = vi.fn<(event: WatchdogEvent) => void>();
    const start = NOW;
    const portEvents = (): number =>
      publish.mock.calls.filter(([e]) => e.summary === 'Unexpected open port 2999').length;
    await runNetworkCheckOnce({ collectorDir: dir, publish, now: () => start });
    await runNetworkCheckOnce({ collectorDir: dir, publish, now: () => start + 30_000 });
    expect(portEvents()).toBe(1);
    const later = start + 6 * 3_600_000 + 1;
    await writeSnapshots(
      { listening: [{ proto: 'tcp', localAddress: '0.0.0.0', port: 2999 }] },
      new Date(later).toISOString(),
    );
    await runNetworkCheckOnce({ collectorDir: dir, publish, now: () => later });
    expect(portEvents()).toBe(2);
  });

  it('publishes a confirmed-threat ban spike when totalBanned jumps across two snapshots', async () => {
    const publish = vi.fn<(event: WatchdogEvent) => void>();
    await writeSnapshots({ totalBanned: 5 });
    await check(publish, { banSpikeThreshold: 10 });
    await writeSnapshots({ totalBanned: 20 });
    await check(publish, { banSpikeThreshold: 10 });
    const spike = publish.mock.calls.map(([e]) => e).find((e) => e.source.endsWith('/fail2ban'));
    expect(spike).toMatchObject({ severity: 'confirmed-threat' });
    expect(spike?.rawEvidence).toEqual({
      kind: 'fail2ban-ban-spike',
      totalDelta: 15,
      byJail: { 'claw-nginx-scan': 15 },
    });
  });

  it('flags a monitored container talking to the internet, ignores host processes and allowed rows', async () => {
    await writeSnapshots({
      outbound: [
        {
          remoteAddress: '93.184.216.34',
          remotePort: 443,
          process: 'claw-memory-service',
          container: 'claw-memory-service',
        },
        { remoteAddress: '93.184.216.34', remotePort: 443, process: 'curl' },
        {
          remoteAddress: '10.0.0.4',
          remotePort: 5432,
          process: 'x',
          container: 'claw-memory-service',
        },
        {
          remoteAddress: '93.184.216.34',
          remotePort: 443,
          process: 'other',
          container: 'unmonitored',
        },
      ],
    });
    const publish = vi.fn<(event: WatchdogEvent) => void>();
    await check(publish, { monitoredContainers: ['claw-memory-service'] });
    expect(publish).toHaveBeenCalledTimes(1);
    expect(publish.mock.calls[0]?.[0].rawEvidence).toEqual({
      kind: 'unexpected-outbound',
      containerName: 'claw-memory-service',
      remoteAddress: '93.184.216.34',
      remotePort: 443,
      protocol: 'tcp',
    });
  });

  it('goes idle host-collector-missing when the directory or files are absent, and reads nothing', async () => {
    const publish = vi.fn<(event: WatchdogEvent) => void>();
    await runNetworkCheckOnce({ collectorDir: path.join(dir, 'nope'), now: () => NOW, publish });
    expect(publish).not.toHaveBeenCalled();
    expect(heartbeat()).toMatchObject({ state: 'idle', reason: 'host-collector-missing' });
  });

  it('goes idle host-collector-stale for a snapshot older than 120 s, even with an alarming port in it', async () => {
    await writeSnapshots(
      { listening: [{ proto: 'tcp', localAddress: '0.0.0.0', port: 6379 }] },
      '2026-12-06T11:50:00.000Z',
    );
    const publish = vi.fn<(event: WatchdogEvent) => void>();
    await check(publish);
    expect(publish).not.toHaveBeenCalled();
    expect(heartbeat()).toMatchObject({ state: 'idle', reason: 'host-collector-stale' });
  });

  it('goes idle input-unreadable for garbage and still treats a half-good pair honestly', async () => {
    await writeSnapshots({});
    await writeFile(path.join(dir, 'network.json'), '{not json');
    const publish = vi.fn<(event: WatchdogEvent) => void>();
    await check(publish);
    expect(heartbeat()).toMatchObject({ state: 'idle', reason: 'input-unreadable:network.json' });

    await writeSnapshots({});
    await writeFile(
      path.join(dir, 'fail2ban.json'),
      JSON.stringify({ collectedAt: FRESH, jails: 'x' }),
    );
    await check(publish);
    expect(heartbeat()).toMatchObject({ state: 'idle', reason: 'input-unreadable:fail2ban.json' });
  });

  it('keeps scanning ports when only fail2ban.json is stale, but reports the gap', async () => {
    await writeSnapshots({ listening: [{ proto: 'tcp', localAddress: '0.0.0.0', port: 3000 }] });
    await writeFile(
      path.join(dir, 'fail2ban.json'),
      JSON.stringify({ collectedAt: '2026-12-06T11:00:00.000Z', jails: [] }),
    );
    const publish = vi.fn<(event: WatchdogEvent) => void>();
    await check(publish);
    expect(publish).toHaveBeenCalledTimes(1);
    expect(heartbeat()).toMatchObject({ state: 'idle', reason: 'host-collector-stale' });
  });

  it('drops malformed rows instead of throwing', async () => {
    await writeFile(
      path.join(dir, 'network.json'),
      JSON.stringify({
        collectedAt: FRESH,
        listening: [null, 5, { proto: 'tcp' }, { proto: 'tcp', localAddress: 1, port: 'x' }],
        outbound: 'no',
      }),
    );
    await writeFile(
      path.join(dir, 'fail2ban.json'),
      JSON.stringify({ collectedAt: FRESH, jails: [null, { name: 1 }] }),
    );
    const publish = vi.fn<(event: WatchdogEvent) => void>();
    await check(publish);
    expect(publish).not.toHaveBeenCalled();
    expect(heartbeat()).toMatchObject({ state: 'active' });
  });
});

describe('start/stop', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    stop();
    vi.useRealTimers();
  });

  it('stop() is safe when not running and start() twice does not stack timers', () => {
    stop();
    start({ config: { intervalMs: 1000 }, collectorDir: dir });
    start({ config: { intervalMs: 1000 }, collectorDir: dir });
    expect(vi.getTimerCount()).toBe(1);
    stop();
    expect(vi.getTimerCount()).toBe(0);
  });
});
