/* eslint-disable security/detect-non-literal-fs-filename -- fixtures are written under the test's own temp directory. */
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { WatchdogEvent } from '../../../shared/event-bus';
import type { HostResolver } from '../egress-resolver';
import { runNetworkCheckOnce, stop } from '../index';

/** Advances past the 6 h repeat window before each run, so one test never mutes the next. */
const clock = { now: Date.parse('2026-12-07T12:00:00.000Z') };
const GEMINI = 'generativelanguage.googleapis.com';
const GEMINI_IP = '198.51.100.10';

let dir = '';

async function run(
  snapshot: { listening?: unknown[]; outbound?: unknown[] },
  resolveHost: HostResolver = async (host) => (host === GEMINI ? [GEMINI_IP] : []),
): Promise<WatchdogEvent[]> {
  const events: WatchdogEvent[] = [];
  clock.now += 7 * 60 * 60 * 1000;
  await writeFile(
    path.join(dir, 'network.json'),
    JSON.stringify({
      collectedAt: new Date(clock.now).toISOString(),
      listening: snapshot.listening ?? [],
      outbound: snapshot.outbound ?? [],
    }),
  );
  await runNetworkCheckOnce({
    collectorDir: dir,
    now: () => clock.now,
    publish: (event) => events.push(event),
    resolveHost,
  });
  return events;
}

const socket = (process: string | null, localAddress = '0.0.0.0'): unknown => ({
  proto: 'tcp',
  localAddress,
  port: 2224,
  process,
});

const connection = (container: string, remoteAddress: string, remotePort = 443): unknown => ({
  container,
  remoteAddress,
  remotePort,
});

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'net-allow-'));
});

afterEach(async () => {
  stop();
  await rm(dir, { recursive: true, force: true });
});

describe('port 2224', () => {
  it('is expected while the hosting agent holds it', async () => {
    expect(await run({ listening: [socket('nydus-ex-api')] })).toEqual([]);
  });

  it.each([
    ['another process', [socket('nc')]],
    ['an unknown owner', [socket(null)]],
    ['a look-alike name', [socket('nydus-ex-api2')]],
    ['a second owner', [socket('nydus-ex-api'), socket('nc', '::')]],
  ])('is reported for %s', async (_label, listening) => {
    const events = await run({ listening });
    expect(events.map((event) => event.rawEvidence['kind'])).toEqual(['unexpected-open-port']);
  });
});

describe('per-service allowed destinations', () => {
  it('allows file-service to reach Gemini on 443', async () => {
    expect(await run({ outbound: [connection('claw-file-service', GEMINI_IP)] })).toEqual([]);
    expect(
      await run({ outbound: [connection('claw-file-service', `::ffff:${GEMINI_IP}`)] }),
    ).toEqual([]);
  });

  it.each([
    ['another address', connection('claw-file-service', '203.0.113.7')],
    ['another port', connection('claw-file-service', GEMINI_IP, 8443)],
    ['a service without that host', connection('claw-memory-service', GEMINI_IP)],
  ])('still reports %s', async (_label, outbound) => {
    const events = await run({ outbound: [outbound] });
    expect(events.map((event) => event.rawEvidence['kind'])).toEqual(['unexpected-outbound']);
  });

  it('reports when DNS fails, even for an address seen before', async () => {
    const outbound = [connection('claw-file-service', GEMINI_IP)];
    expect(await run({ outbound })).toEqual([]);
    const events = await run({ outbound }, async () => {
      throw new Error('dns down');
    });
    expect(events).toHaveLength(1);
  });

  it('keeps an earlier address while the host still resolves', async () => {
    const outbound = [connection('claw-file-service', GEMINI_IP)];
    await run({ outbound });
    expect(await run({ outbound }, async () => ['198.51.100.99'])).toEqual([]);
  });
});
