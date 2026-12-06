import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { ContainerWatcherConfig } from '../config';
import type { ContainerInspector, ContainerSummary } from '../types';
import { ContainerWatcher } from '../watcher';

function makeContainer(overrides: Partial<ContainerSummary> = {}): ContainerSummary {
  return {
    id: 'c1',
    name: 'claw-chat-service-1',
    composeService: 'chat-service',
    image: 'claw-chat-service:latest',
    state: 'running',
    status: 'Up 2 hours',
    restartCount: 0,
    startedAt: new Date('2026-12-01T00:00:00Z'),
    user: 'nestjs',
    runningAsRoot: false,
    cpuPercent: 1,
    memUsageBytes: 50 * 1024 * 1024,
    memLimitBytes: 512 * 1024 * 1024,
    ...overrides,
  };
}

class FakeInspector implements ContainerInspector {
  private snapshots: ContainerSummary[][] = [];

  queue(snapshot: ContainerSummary[]): void {
    this.snapshots.push(snapshot);
  }

  async listContainers(): Promise<ContainerSummary[]> {
    return this.snapshots.shift() ?? [];
  }
}

const TEST_CONFIG_OVERRIDES: Partial<ContainerWatcherConfig> = {
  pollIntervalMs: 60_000,
  crashLoopRestartThreshold: 3,
  crashLoopWindowMs: 60_000,
  resourceBaselineMinSamples: 3,
  resourceBaselineMaxSamples: 10,
  resourceSpikeStddevMultiplier: 4,
  resourceSpikeMinCpuPercent: 50,
  resourceSpikeMinMemBytes: 256 * 1024 * 1024,
};

function makeWatcher(inspector: ContainerInspector) {
  const emit = vi.fn();
  let clock = 0;
  let nextId = 0;
  const watcher = new ContainerWatcher({
    inspector,
    emit,
    config: TEST_CONFIG_OVERRIDES,
    now: () => clock,
    generateId: () => `id-${nextId++}`,
  });
  return { watcher, emit, advanceClock: (ms: number) => (clock += ms) };
}

describe('ContainerWatcher.poll — unknown container', () => {
  it('emits a confirmed-threat event the first time an unrecognized container appears', async () => {
    const inspector = new FakeInspector();
    inspector.queue([
      makeContainer({ id: 'x1', name: 'crypto-miner', composeService: 'crypto-miner' }),
    ]);
    const { watcher, emit } = makeWatcher(inspector);

    await watcher.poll();

    expect(emit).toHaveBeenCalledTimes(1);
    const event = emit.mock.calls[0]?.[0];
    expect(event.domain).toBe('container');
    expect(event.severity).toBe('confirmed-threat');
    expect(event.source).toBe('crypto-miner');
    expect(event.rawEvidence).toMatchObject({ kind: 'unknown-container' });
  });

  it('does not re-emit on the next poll while the same unknown container is still there', async () => {
    const inspector = new FakeInspector();
    const unknown = makeContainer({
      id: 'x1',
      name: 'crypto-miner',
      composeService: 'crypto-miner',
    });
    inspector.queue([unknown]);
    inspector.queue([unknown]);
    const { watcher, emit } = makeWatcher(inspector);

    await watcher.poll();
    await watcher.poll();

    expect(emit).toHaveBeenCalledTimes(1);
  });
});

describe('ContainerWatcher.poll — root process', () => {
  it('emits a suspicious event for a backend container running as root that is not allow-listed', async () => {
    const inspector = new FakeInspector();
    inspector.queue([makeContainer({ user: '0:0', runningAsRoot: true })]);
    const { watcher, emit } = makeWatcher(inspector);

    await watcher.poll();

    expect(emit).toHaveBeenCalledTimes(1);
    const event = emit.mock.calls[0]?.[0];
    expect(event.severity).toBe('suspicious');
    expect(event.rawEvidence).toMatchObject({ kind: 'root-process' });
  });

  it('never flags file-service running as root (documented exception)', async () => {
    const inspector = new FakeInspector();
    inspector.queue([
      makeContainer({
        name: 'claw-file-service-1',
        composeService: 'file-service',
        user: '0:0',
        runningAsRoot: true,
      }),
    ]);
    const { watcher, emit } = makeWatcher(inspector);

    await watcher.poll();

    expect(emit).not.toHaveBeenCalled();
  });

  it('never flags a vendored container (e.g. redis) for running as root', async () => {
    const inspector = new FakeInspector();
    inspector.queue([
      makeContainer({ name: 'redis', composeService: 'redis', user: 'root', runningAsRoot: true }),
    ]);
    const { watcher, emit } = makeWatcher(inspector);

    await watcher.poll();

    expect(emit).not.toHaveBeenCalled();
  });
});

describe('ContainerWatcher.poll — crash loop', () => {
  it('emits a suspicious event once restarts within the window reach the threshold', async () => {
    const inspector = new FakeInspector();
    const { watcher, emit, advanceClock } = makeWatcher(inspector);

    inspector.queue([makeContainer({ restartCount: 0 })]);
    await watcher.poll();
    expect(emit).not.toHaveBeenCalled();

    advanceClock(1_000);
    inspector.queue([makeContainer({ restartCount: 1 })]);
    await watcher.poll();
    expect(emit).not.toHaveBeenCalled();

    advanceClock(1_000);
    inspector.queue([makeContainer({ restartCount: 2 })]);
    await watcher.poll();
    expect(emit).not.toHaveBeenCalled();

    advanceClock(1_000);
    inspector.queue([makeContainer({ restartCount: 3 })]);
    await watcher.poll();

    expect(emit).toHaveBeenCalledTimes(1);
    const event = emit.mock.calls[0]?.[0];
    expect(event.severity).toBe('suspicious');
    expect(event.rawEvidence).toMatchObject({ kind: 'crash-loop' });
  });
});

describe('ContainerWatcher.poll — resource spike', () => {
  it('emits a suspicious event when usage jumps far outside the established baseline', async () => {
    const inspector = new FakeInspector();
    const { watcher, emit, advanceClock } = makeWatcher(inspector);

    // Establish a quiet baseline (~1% CPU) over a few polls.
    for (let i = 0; i < 4; i += 1) {
      inspector.queue([makeContainer({ cpuPercent: 1 })]);
      await watcher.poll();
      advanceClock(20_000);
    }
    expect(emit).not.toHaveBeenCalled();

    // Then a huge, sustained jump.
    inspector.queue([makeContainer({ cpuPercent: 400 })]);
    await watcher.poll();

    expect(emit).toHaveBeenCalledTimes(1);
    const event = emit.mock.calls[0]?.[0];
    expect(event.severity).toBe('suspicious');
    expect(event.rawEvidence).toMatchObject({ kind: 'resource-spike' });
  });

  it('does not flag an idle container drifting slightly, even with many samples', async () => {
    const inspector = new FakeInspector();
    const { watcher, emit, advanceClock } = makeWatcher(inspector);

    for (const cpu of [0.1, 0.2, 0.1, 0.3, 0.2, 0.1, 0.2]) {
      inspector.queue([makeContainer({ cpuPercent: cpu })]);
      await watcher.poll();
      advanceClock(20_000);
    }

    expect(emit).not.toHaveBeenCalled();
  });
});

describe('ContainerWatcher.poll — bookkeeping', () => {
  it('forgets state for a container that disappears, so a reused id starts clean', async () => {
    const inspector = new FakeInspector();
    const { watcher, emit } = makeWatcher(inspector);

    inspector.queue([
      makeContainer({ id: 'x1', composeService: 'crypto-miner', name: 'crypto-miner' }),
    ]);
    await watcher.poll();
    expect(emit).toHaveBeenCalledTimes(1);

    // Container removed.
    inspector.queue([]);
    await watcher.poll();

    // Same id reappears later — should flag again, not be treated as "still active".
    inspector.queue([
      makeContainer({ id: 'x1', composeService: 'crypto-miner', name: 'crypto-miner' }),
    ]);
    await watcher.poll();

    expect(emit).toHaveBeenCalledTimes(2);
  });

  it('ignores an overlapping poll while one is already in flight', async () => {
    let resolveFirst: (() => void) | undefined;
    const slowInspector: ContainerInspector = {
      listContainers: () =>
        new Promise((resolve) => {
          resolveFirst = () => resolve([]);
        }),
    };
    const { watcher } = makeWatcher(slowInspector);

    const firstPoll = watcher.poll();
    const secondPollResult = await watcher.poll(); // should return immediately, empty
    expect(secondPollResult).toEqual([]);

    resolveFirst?.();
    await firstPoll;
  });
});

describe('ContainerWatcher.start/stop', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  it('polls on the configured interval until stopped', async () => {
    const inspector = new FakeInspector();
    const { watcher } = makeWatcher(inspector);
    const pollSpy = vi.spyOn(watcher, 'poll');

    watcher.start();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(pollSpy).toHaveBeenCalledTimes(1);

    watcher.stop();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(pollSpy).toHaveBeenCalledTimes(1);

    vi.useRealTimers();
  });

  it('start() is idempotent — calling it twice does not create a second timer', async () => {
    const inspector = new FakeInspector();
    const { watcher } = makeWatcher(inspector);
    const pollSpy = vi.spyOn(watcher, 'poll');

    watcher.start();
    watcher.start();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(pollSpy).toHaveBeenCalledTimes(1);

    watcher.stop();
    vi.useRealTimers();
  });
});

describe('ContainerWatcher.start — Docker not reachable', () => {
  it('a failing poll is logged, never an unhandled rejection that stops the service', async () => {
    vi.useFakeTimers();
    const unhandled = vi.fn();
    process.on('unhandledRejection', unhandled);
    const inspector: ContainerInspector = {
      listContainers: async (): Promise<ContainerSummary[]> => {
        throw new Error('spawn docker ENOENT');
      },
    };
    const watcher = new ContainerWatcher({
      inspector,
      config: { ...TEST_CONFIG_OVERRIDES, pollIntervalMs: 10 },
    });

    watcher.start();
    await vi.advanceTimersByTimeAsync(50);
    watcher.stop();
    vi.useRealTimers();
    await new Promise((resolve) => setImmediate(resolve));
    process.off('unhandledRejection', unhandled);

    expect(unhandled).not.toHaveBeenCalled();
  });
});
