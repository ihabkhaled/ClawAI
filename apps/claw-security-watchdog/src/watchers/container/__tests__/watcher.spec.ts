import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  getWatcherHeartbeatRegistry,
  resetWatcherHeartbeatRegistry,
} from '../../../self-protection/watcher-reporter';
import { ContainerWatcher } from '../watcher';
import { makeTmpCollector, rawContainer, type TmpCollector } from './fixtures';

const NOW = Date.parse('2026-12-06T12:00:00Z');

function snapshot(
  containers: Array<Record<string, unknown>>,
  collectedAt = '2026-12-06T11:59:50Z',
) {
  return { collectedAt, collectorVersion: '1', containers };
}

function row() {
  return getWatcherHeartbeatRegistry()
    .snapshot(['container'])
    .find((entry) => entry.name === 'container');
}

describe('ContainerWatcher (reads docker.json from the collector dir)', () => {
  let collector: TmpCollector;
  beforeEach(async () => {
    collector = await makeTmpCollector();
  });
  afterEach(async () => {
    resetWatcherHeartbeatRegistry();
    await collector.cleanup();
  });

  function make(clock: { now: number }) {
    const emit = vi.fn();
    let id = 0;
    const watcher = new ContainerWatcher({
      emit,
      config: {
        collectorDir: collector.dir,
        crashLoopRestartThreshold: 3,
        missingSnapshotsThreshold: 2,
      },
      now: () => clock.now,
      generateId: () => `id-${id++}`,
    });
    return { watcher, emit };
  }

  it('is idle host-collector-missing when docker.json is absent, and emits nothing', async () => {
    const { watcher, emit } = make({ now: NOW });
    expect(await watcher.poll()).toEqual([]);
    expect(emit).not.toHaveBeenCalled();
    expect(row()).toMatchObject({ state: 'idle', reason: 'host-collector-missing' });
  });

  it('is idle host-collector-stale when the snapshot is older than 120 s', async () => {
    await collector.write('docker.json', snapshot([rawContainer()], '2026-12-06T11:55:00Z'));
    const { watcher, emit } = make({ now: NOW });
    await watcher.poll();
    expect(emit).not.toHaveBeenCalled();
    expect(row()).toMatchObject({ state: 'idle', reason: 'host-collector-stale' });
  });

  it('is idle input-unreadable on invalid JSON content', async () => {
    await collector.write('docker.json', 'not an object');
    const { watcher } = make({ now: NOW });
    await watcher.poll();
    expect(row()).toMatchObject({ state: 'idle', reason: 'input-unreadable:docker.json' });
  });

  it('is active and quiet for a healthy fresh snapshot', async () => {
    await collector.write('docker.json', snapshot([rawContainer()]));
    const { watcher, emit } = make({ now: NOW });
    expect(await watcher.poll()).toEqual([]);
    expect(emit).not.toHaveBeenCalled();
    expect(row()).toMatchObject({ state: 'active', reason: null });
  });

  it('emits a container-domain event once for a sustained finding', async () => {
    await collector.write(
      'docker.json',
      snapshot([rawContainer({ id: 'x1', name: 'miner', image: 'x/miner', privileged: true })]),
    );
    const clock = { now: NOW };
    const { watcher, emit } = make(clock);
    await watcher.poll();
    expect(emit.mock.calls.map((call) => call[0].rawEvidence.kind).sort()).toEqual([
      'privileged-container',
      'unknown-container',
    ]);
    expect(emit.mock.calls[0]?.[0]).toMatchObject({ domain: 'container', source: 'miner' });

    await collector.write(
      'docker.json',
      snapshot(
        [rawContainer({ id: 'x1', name: 'miner', image: 'x/miner', privileged: true })],
        '2026-12-06T11:59:55Z',
      ),
    );
    await watcher.poll();
    expect(emit).toHaveBeenCalledTimes(2);
  });

  it('detects a crash loop from restartCount growth between snapshots', async () => {
    const clock = { now: NOW };
    const { watcher, emit } = make(clock);
    const write = (count: number, at: string) =>
      collector.write('docker.json', snapshot([rawContainer({ restartCount: count })], at));
    await write(0, '2026-12-06T11:59:50Z');
    await watcher.poll();
    clock.now += 20_000;
    await write(1, '2026-12-06T12:00:10Z');
    await watcher.poll();
    expect(emit).not.toHaveBeenCalled();
    clock.now += 20_000;
    await write(4, '2026-12-06T12:00:30Z');
    await watcher.poll();
    expect(emit.mock.calls[0]?.[0].rawEvidence.kind).toBe('crash-loop');
  });

  it('reports a known container that stays absent for consecutive new snapshots', async () => {
    const clock = { now: NOW };
    const { watcher, emit } = make(clock);
    await collector.write('docker.json', snapshot([rawContainer()], '2026-12-06T11:59:50Z'));
    await watcher.poll();
    for (const at of ['2026-12-06T12:00:05Z', '2026-12-06T12:00:20Z', '2026-12-06T12:00:35Z']) {
      clock.now += 15_000;
      await collector.write('docker.json', snapshot([], at));
      await watcher.poll();
    }
    const kinds = emit.mock.calls.map((call) => call[0].rawEvidence.kind);
    expect(kinds).toEqual(['container-missing']);
  });

  it('does not report a known container that was never seen at all', async () => {
    const clock = { now: NOW };
    const { watcher, emit } = make(clock);
    for (const at of ['2026-12-06T11:59:50Z', '2026-12-06T12:00:05Z', '2026-12-06T12:00:20Z']) {
      clock.now += 15_000;
      await collector.write('docker.json', snapshot([], at));
      await watcher.poll();
    }
    expect(emit).not.toHaveBeenCalled();
  });

  it('does not report a container that was only ever seen not running (never started)', async () => {
    const clock = { now: NOW };
    const { watcher, emit } = make(clock);
    await collector.write(
      'docker.json',
      snapshot([rawContainer({ state: 'created', health: null })], '2026-12-06T11:59:50Z'),
    );
    await watcher.poll();
    for (const at of ['2026-12-06T12:00:05Z', '2026-12-06T12:00:20Z', '2026-12-06T12:00:35Z']) {
      clock.now += 15_000;
      await collector.write('docker.json', snapshot([], at));
      await watcher.poll();
    }
    const kinds = emit.mock.calls.map((call) => call[0].rawEvidence.kind);
    expect(kinds).not.toContain('container-missing');
  });

  it('reports a container that was seen running, stopped, and then vanished', async () => {
    const clock = { now: NOW };
    const { watcher, emit } = make(clock);
    await collector.write('docker.json', snapshot([rawContainer()], '2026-12-06T11:59:50Z'));
    await watcher.poll();
    clock.now += 15_000;
    await collector.write(
      'docker.json',
      snapshot([rawContainer({ state: 'exited', exitCode: 0 })], '2026-12-06T12:00:05Z'),
    );
    await watcher.poll();
    for (const at of ['2026-12-06T12:00:20Z', '2026-12-06T12:00:35Z']) {
      clock.now += 15_000;
      await collector.write('docker.json', snapshot([], at));
      await watcher.poll();
    }
    const kinds = emit.mock.calls.map((call) => call[0].rawEvidence.kind);
    expect(kinds).toContain('container-missing');
  });

  it('does not count the same snapshot twice', async () => {
    await collector.write('docker.json', snapshot([], '2026-12-06T11:59:50Z'));
    const { watcher } = make({ now: NOW });
    await watcher.poll();
    await expect(watcher.poll()).resolves.toEqual([]);
  });
});
