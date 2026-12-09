import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { runOnePoll, start, stop, type McpPollContext } from '../index.js';
import { createMcpWatcherState, type McpActivityEvent } from '../types.js';
import type { McpActivitySource } from '../source.js';

const DETECTOR_DEFAULTS = {
  spikeThreshold: 60,
  spikeWindowMs: 60_000,
  deniedBurstThreshold: 10,
  deniedBurstWindowMs: 60_000,
  registrationBurstThreshold: 3,
  registrationWindowMs: 600_000,
};

function fakeSource(batches: McpActivityEvent[][]): McpActivitySource {
  let callIndex = 0;
  return {
    pull: async (): Promise<McpActivityEvent[]> => {
      const batch = batches[callIndex] ?? [];
      callIndex += 1;
      return Promise.resolve(batch);
    },
  };
}

describe('runOnePoll', () => {
  it('publishes one WatchdogEvent per detector finding', async () => {
    const published: unknown[] = [];
    const context: McpPollContext = {
      source: fakeSource([
        [
          {
            kind: 'tool-invocation',
            callId: 'call-1',
            userId: 'user-1',
            targetKind: 'SERVER',
            targetId: 'server-1',
            toolName: 'read_file',
            riskLevel: 'READ',
            args: { path: '../../etc/passwd' },
            surface: 'chat',
            occurredAt: new Date('2026-12-05T00:00:00.000Z'),
          },
        ],
      ]),
      config: {
        pollIntervalMs: 1_000,
        probingFailureThreshold: 5,
        probingWindowMs: 60_000,
        extraBlockedHostSubstrings: [],
        ...DETECTOR_DEFAULTS,
      },
      publish: (event) => published.push(event),
      state: createMcpWatcherState(),
    };

    const findingCount = await runOnePoll(context);

    expect(findingCount).toBe(1);
    expect(published).toHaveLength(1);
    expect(published[0]).toMatchObject({
      domain: 'mcp',
      severity: 'suspicious',
      rawEvidence: { kind: 'suspicious-tool-argument' },
    });
  });

  it('publishes nothing when the source has no new events', async () => {
    const published: unknown[] = [];
    const context: McpPollContext = {
      source: fakeSource([[]]),
      config: {
        pollIntervalMs: 1_000,
        probingFailureThreshold: 5,
        probingWindowMs: 60_000,
        extraBlockedHostSubstrings: [],
        ...DETECTOR_DEFAULTS,
      },
      publish: (event) => published.push(event),
      state: createMcpWatcherState(),
    };

    expect(await runOnePoll(context)).toBe(0);
    expect(published).toHaveLength(0);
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

  it('polls the injected source on the configured interval and publishes findings', async () => {
    const published: unknown[] = [];
    const connectionFailure: McpActivityEvent = {
      kind: 'connection-attempt',
      serverId: 'server-9',
      ownerUserId: 'user-1',
      host: '169.254.169.254',
      origin: 'invoke-handshake',
      outcome: 'url-blocked',
      occurredAt: new Date(),
    };

    start({
      source: fakeSource([[connectionFailure], [], []]),
      config: { pollIntervalMs: 1_000 },
      publish: (event) => published.push(event),
    });

    await vi.advanceTimersByTimeAsync(1_000);
    expect(published).toHaveLength(1);

    await vi.advanceTimersByTimeAsync(1_000);
    expect(published).toHaveLength(1);
  });

  it('stop() prevents further polling', async () => {
    const published: unknown[] = [];
    const connectionFailure: McpActivityEvent = {
      kind: 'connection-attempt',
      serverId: 'server-9',
      ownerUserId: 'user-1',
      host: '169.254.169.254',
      origin: 'invoke-handshake',
      outcome: 'url-blocked',
      occurredAt: new Date(),
    };

    start({
      source: fakeSource([[connectionFailure], [connectionFailure]]),
      config: { pollIntervalMs: 1_000 },
      publish: (event) => published.push(event),
    });

    stop();
    await vi.advanceTimersByTimeAsync(5_000);

    expect(published).toHaveLength(0);
  });

  it('calling start() twice stops the first run before starting the second', async () => {
    const firstPublished: unknown[] = [];
    const secondPublished: unknown[] = [];
    const connectionFailure: McpActivityEvent = {
      kind: 'connection-attempt',
      serverId: 'server-9',
      ownerUserId: 'user-1',
      host: '169.254.169.254',
      origin: 'invoke-handshake',
      outcome: 'url-blocked',
      occurredAt: new Date(),
    };

    start({
      source: fakeSource([[connectionFailure]]),
      config: { pollIntervalMs: 1_000 },
      publish: (e) => firstPublished.push(e),
    });
    start({
      source: fakeSource([[connectionFailure]]),
      config: { pollIntervalMs: 1_000 },
      publish: (e) => secondPublished.push(e),
    });

    await vi.advanceTimersByTimeAsync(1_000);

    expect(firstPublished).toHaveLength(0);
    expect(secondPublished).toHaveLength(1);
  });
});

describe('runOnePoll feed health', () => {
  it('reports feed-unreachable and publishes nothing when the feed cannot be read', async () => {
    const { McpFeedUnreachableError } = await import('../source.js');
    const { getWatcherHeartbeatRegistry, resetWatcherHeartbeatRegistry } =
      await import('../../../self-protection/watcher-reporter.js');
    resetWatcherHeartbeatRegistry();
    const published: unknown[] = [];
    const context: McpPollContext = {
      source: {
        pull: (): Promise<McpActivityEvent[]> =>
          Promise.reject(new McpFeedUnreachableError('feed timed out')),
      },
      config: {
        pollIntervalMs: 1_000,
        probingFailureThreshold: 5,
        probingWindowMs: 60_000,
        extraBlockedHostSubstrings: [],
        ...DETECTOR_DEFAULTS,
      },
      publish: (event) => published.push(event),
      state: createMcpWatcherState(),
    };

    expect(await runOnePoll(context)).toBe(0);
    expect(published).toHaveLength(0);
    const row = getWatcherHeartbeatRegistry()
      .snapshot(['mcp'])
      .find((entry) => entry.name === 'mcp');
    expect(row).toMatchObject({ state: 'idle', reason: 'feed-unreachable' });
  });
});
