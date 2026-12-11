/* eslint-disable security/detect-non-literal-fs-filename -- fixtures are written under the test's own temp directory. */
import { appendFile, mkdtemp, rename, rm, truncate, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  getWatcherSnapshot,
  resetWatcherHeartbeatRegistry,
} from '../../../self-protection/watcher-reporter';
import type { WatchdogEvent } from '../../../shared/event-bus';
import type { Fail2banActionRecord } from '../ban-records';
import { parseEventLine } from '../event-line';
import { createEventsTailer } from '../events-tailer';
import { createFail2banPoller, start, stop } from '../index';

const NOW = Date.parse('2026-12-06T12:00:00.000Z');
let dir = '';
let eventsFile = '';

const line = (
  jail: string,
  action: string,
  ip: string,
  extra: Record<string, unknown> = {},
): string => `${JSON.stringify({ ts: '2026-12-06T11:59:58.100Z', jail, action, ip, ...extra })}\n`;

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'f2b-collector-'));
  eventsFile = path.join(dir, 'fail2ban-events.jsonl');
  resetWatcherHeartbeatRegistry();
});

afterEach(async () => {
  stop();
  await rm(dir, { recursive: true, force: true });
});

describe('parseEventLine', () => {
  it('accepts ban and unban, ipv4 and ipv6', () => {
    expect(parseEventLine(line('sshd', 'ban', '203.0.113.9', { failures: 12 }))).toMatchObject({
      jail: 'sshd',
      action: 'ban',
      ip: '203.0.113.9',
      failures: 12,
    });
    expect(parseEventLine(line('sshd', 'unban', '2001:db8::1'))?.failures).toBe(0);
  });

  it.each([
    ['restore', line('sshd', 'restore', '203.0.113.9')],
    ['found', line('sshd', 'found', '203.0.113.9')],
    ['bad ip', line('sshd', 'ban', 'not-an-ip')],
    ['bad jail', line('bad jail!', 'ban', '203.0.113.9')],
    ['bad ts', JSON.stringify({ ts: 'x', jail: 'a', action: 'ban', ip: '203.0.113.9' })],
    ['not json', '{oops'],
    ['array', '[1]'],
    ['empty', '  '],
  ])('rejects %s', (_name, text) => {
    expect(parseEventLine(text)).toBeNull();
  });
});

describe('createEventsTailer', () => {
  it('starts at the END of an existing file, then returns only new complete lines', async () => {
    await writeFile(eventsFile, line('sshd', 'ban', '203.0.113.1'));
    const tailer = createEventsTailer(eventsFile);
    expect(await tailer.readNewLines()).toEqual([]);
    await appendFile(eventsFile, `${line('sshd', 'ban', '203.0.113.2')}{"half`);
    expect(await tailer.readNewLines()).toHaveLength(1);
    await appendFile(eventsFile, '":1}\n');
    expect(await tailer.readNewLines()).toEqual(['{"half":1}']);
  });

  it('reads a file that appears later from its first line', async () => {
    const tailer = createEventsTailer(eventsFile);
    expect(await tailer.readNewLines()).toEqual([]);
    await writeFile(eventsFile, line('sshd', 'ban', '203.0.113.1'));
    expect(await tailer.readNewLines()).toHaveLength(1);
  });

  it('finishes the rotated file, then reads the new one from byte 0', async () => {
    await writeFile(eventsFile, line('sshd', 'ban', '203.0.113.1'));
    const tailer = createEventsTailer(eventsFile);
    await tailer.readNewLines();
    await appendFile(eventsFile, line('sshd', 'ban', '203.0.113.2'));
    await rename(eventsFile, `${eventsFile}.1`);
    await writeFile(eventsFile, line('sshd', 'ban', '203.0.113.3'));
    const lines = await tailer.readNewLines();
    expect(lines.map((l) => (JSON.parse(l) as { ip: string }).ip)).toEqual([
      '203.0.113.2',
      '203.0.113.3',
    ]);
    expect(await tailer.readNewLines()).toEqual([]);
  });

  it('restarts from the beginning when the file shrinks in place', async () => {
    await writeFile(eventsFile, line('sshd', 'ban', '203.0.113.1').repeat(3));
    const tailer = createEventsTailer(eventsFile);
    await tailer.readNewLines();
    await truncate(eventsFile, 0);
    await appendFile(eventsFile, line('sshd', 'ban', '203.0.113.9'));
    expect(await tailer.readNewLines()).toHaveLength(1);
  });

  it('survives a rotation whose old file is already gone', async () => {
    await writeFile(eventsFile, line('sshd', 'ban', '203.0.113.1'));
    const tailer = createEventsTailer(eventsFile);
    await tailer.readNewLines();
    await rm(eventsFile);
    // Linux stamps files in steps of a few ms, and may reuse the inode: a rotation is never this quick.
    await new Promise((resolve) => setTimeout(resolve, 25));
    await writeFile(eventsFile, line('sshd', 'ban', '203.0.113.3'));
    expect(await tailer.readNewLines()).toHaveLength(1);
  });
});

async function freshCollector(): Promise<void> {
  await writeFile(
    path.join(dir, 'fail2ban.json'),
    JSON.stringify({
      collectedAt: '2026-12-06T11:59:50.000Z',
      collectorVersion: '1.0.0',
      jails: [],
    }),
  );
}

function setup(config: { maxIndividualPerPoll?: number } = {}): {
  events: WatchdogEvent[];
  rows: Fail2banActionRecord[];
  poll: () => Promise<void>;
} {
  const events: WatchdogEvent[] = [];
  const rows: Fail2banActionRecord[] = [];
  const poller = createFail2banPoller({
    collectorDir: dir,
    now: () => NOW,
    config,
    publish: (event) => events.push(event),
    recordAction: async (row) => {
      rows.push(row);
    },
  });
  return { events, rows, poll: poller.poll };
}

describe('fail2ban poller', () => {
  it('turns a ban and an unban into events and "executed by fail2ban" action rows', async () => {
    await freshCollector();
    await writeFile(eventsFile, '');
    const { events, rows, poll } = setup();
    await poll();
    await appendFile(
      eventsFile,
      line('claw-nginx-scan', 'ban', '203.0.113.9') +
        line('claw-nginx-scan', 'unban', '203.0.113.9'),
    );
    await poll();

    expect(events.map((e) => e.summary)).toEqual([
      'fail2ban banned 203.0.113.9 in jail claw-nginx-scan',
      'fail2ban unbanned 203.0.113.9 in jail claw-nginx-scan',
    ]);
    expect(events[0]).toMatchObject({
      domain: 'network',
      source: '203.0.113.9',
      severity: 'info',
      detectedAt: '2026-12-06T11:59:58.100Z',
      rawEvidence: { kind: 'fail2ban-ban', jail: 'claw-nginx-scan', ip: '203.0.113.9' },
    });
    expect(events[1]?.rawEvidence).toMatchObject({ kind: 'fail2ban-unban' });
    expect(rows[0]).toMatchObject({
      actionSource: 'fail2ban',
      actionType: 'fail2ban-ban',
      target: '203.0.113.9',
      dryRun: false,
      status: 'executed',
      findingId: events[0]?.id,
    });
    expect(rows[0]?.justification).toContain('Executed by fail2ban');
    expect(rows[0]?.decidedAt).toEqual(new Date('2026-12-06T11:59:58.100Z'));
  });

  it('classifies recidive and heavy-failure sshd bans as suspicious, light sshd and the rest as info', async () => {
    await freshCollector();
    await writeFile(eventsFile, '');
    const { events, poll } = setup();
    await poll();
    await appendFile(
      eventsFile,
      line('recidive', 'ban', '203.0.113.1') +
        line('sshd', 'ban', '203.0.113.2', { failures: 10 }) +
        line('sshd', 'ban', '203.0.113.3', { failures: 9 }) +
        line('claw-nginx-flood', 'ban', '203.0.113.4', { failures: 99 }) +
        line('recidive', 'unban', '203.0.113.1'),
    );
    await poll();
    expect(events.map((e) => e.severity)).toEqual([
      'suspicious',
      'suspicious',
      'info',
      'info',
      'info',
    ]);
  });

  it('collapses a 200-ban flood into the per-poll cap plus one summary event and row', async () => {
    await freshCollector();
    await writeFile(eventsFile, '');
    const { events, rows, poll } = setup({ maxIndividualPerPoll: 25 });
    await poll();
    let flood = '';
    for (let i = 1; i <= 200; i += 1) flood += line('claw-nginx-scan', 'ban', `198.51.100.${i}`);
    await appendFile(eventsFile, flood);
    await poll();
    expect(events).toHaveLength(26);
    expect(rows).toHaveLength(26);
    const summary = events[25];
    expect(summary).toMatchObject({
      severity: 'info',
      rawEvidence: { kind: 'fail2ban-ban-burst', count: 175 },
    });
    expect(summary?.summary).toContain('175 more addresses');
    expect(rows[25]).toMatchObject({ actionType: 'fail2ban-ban-burst', actionSource: 'fail2ban' });
    expect(events.every((e) => e.severity === 'info')).toBe(true);
  });

  it('ignores restore, found and garbage lines', async () => {
    await freshCollector();
    await writeFile(eventsFile, '');
    const { events, poll } = setup();
    await poll();
    await appendFile(
      eventsFile,
      `${line('sshd', 'restore', '203.0.113.9')}${line('sshd', 'found', '203.0.113.9')}junk\n`,
    );
    await poll();
    expect(events).toEqual([]);
  });

  it('keeps going when writing the action row fails', async () => {
    await freshCollector();
    await writeFile(eventsFile, '');
    const events: WatchdogEvent[] = [];
    const poller = createFail2banPoller({
      collectorDir: dir,
      now: () => NOW,
      publish: (event) => events.push(event),
      recordAction: async () => {
        throw new Error('mongo down');
      },
    });
    await poller.poll();
    await appendFile(eventsFile, line('sshd', 'ban', '203.0.113.9'));
    await poller.poll();
    expect(events).toHaveLength(1);
  });

  it('reports the collector state on the heartbeat: active, missing, stale', async () => {
    const row = (): { state: string; reason: string | null } | undefined =>
      getWatcherSnapshot().find((r) => r.name === 'fail2ban');
    const state = (name: string): void => {
      vi.stubEnv('WATCHDOG_SELF_PROTECTION_EXPECTED_WATCHERS', name);
    };
    state('fail2ban');
    const { poll } = setup();
    await poll();
    expect(row()).toMatchObject({ state: 'idle', reason: 'host-collector-missing' });

    await writeFile(
      path.join(dir, 'fail2ban.json'),
      JSON.stringify({ collectedAt: '2026-12-06T11:00:00.000Z', jails: [] }),
    );
    await poll();
    expect(row()).toMatchObject({ state: 'idle', reason: 'host-collector-stale' });

    await freshCollector();
    await poll();
    expect(row()).toMatchObject({ state: 'active', reason: null });
    vi.unstubAllEnvs();
  });
});

describe('start/stop', () => {
  it('start twice leaves one timer; stop clears it', () => {
    vi.useFakeTimers();
    try {
      start({ collectorDir: dir, config: { intervalMs: 1000 }, publish: () => {} });
      start({ collectorDir: dir, config: { intervalMs: 1000 }, publish: () => {} });
      expect(vi.getTimerCount()).toBe(1);
      stop();
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });
});
