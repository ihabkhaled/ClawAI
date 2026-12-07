import { afterEach, describe, expect, it, vi } from 'vitest';

import type { WatchdogEvent } from '../../../shared/event-bus';
import { start, stop } from '../index';
import type { MongoDataSource, RedisDataSource } from '../types';

function fakeRedisDataSource(exposed: boolean): RedisDataSource {
  return {
    poll: vi.fn().mockResolvedValue({
      exposure: {
        exposedToOutsideDockerNetwork: exposed,
        checkedFrom: 'external-probe:203.0.113.4',
        evidence: exposed ? 'TCP connect succeeded' : 'connection refused',
        checkedAt: new Date('2026-12-05T00:00:00Z'),
      },
      clientObservations: [],
      commandObservations: [],
      stats: { usedMemoryBytes: 100, keyCount: 1, timestamp: new Date('2026-12-05T00:00:00Z') },
    }),
  };
}

function fakeMongoDataSource(): MongoDataSource {
  return {
    poll: vi.fn().mockResolvedValue({
      exposure: {
        exposedToOutsideDockerNetwork: false,
        checkedFrom: 'external-probe:203.0.113.4',
        evidence: 'connection refused',
        checkedAt: new Date('2026-12-05T00:00:00Z'),
      },
      connectionObservations: [],
      operationObservations: [],
    }),
  };
}

describe('db-redis-mongo watcher start()/stop()', () => {
  afterEach(() => {
    stop();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('polls both data sources immediately and emits a WatchdogEvent for the Redis exposure finding', async () => {
    const emitted: WatchdogEvent[] = [];
    const redisDataSource = fakeRedisDataSource(true);
    const mongoDataSource = fakeMongoDataSource();

    start({
      redisDataSource,
      mongoDataSource,
      emit: (event) => emitted.push(event),
      idFactory: () => 'fixed-id',
    });

    // Allow the immediate (non-interval) poll's promises to settle.
    await vi.waitFor(() => {
      expect(redisDataSource.poll).toHaveBeenCalled();
      expect(mongoDataSource.poll).toHaveBeenCalled();
    });
    await new Promise((resolve) => setImmediate(resolve));

    expect(emitted).toContainEqual(
      expect.objectContaining({ domain: 'db-redis', severity: 'confirmed-threat', id: 'fixed-id' }),
    );
    expect(emitted.map((event) => event.rawEvidence['kind'])).toContain('internet-exposed');
  });

  it('stop() prevents further polling', async () => {
    vi.useFakeTimers();
    const redisDataSource = fakeRedisDataSource(false);
    const mongoDataSource = fakeMongoDataSource();

    start({
      redisDataSource,
      mongoDataSource,
      config: {
        pollIntervalMs: 10,
        redis: {
          riskyCommands: [],
          knownInternalClientAddrPrefixes: [],
          unauthenticatedAttemptBurstThreshold: 3,
          unauthenticatedAttemptBurstWindowMs: 60_000,
          memorySpikeMultiplier: 3,
          memorySpikeMinBytes: 1_000,
          keyCountSpikeMultiplier: 3,
          keyCountSpikeMinCount: 100,
        },
        mongo: {
          adminDbNames: ['admin'],
          knownInternalClientAddrPrefixes: [],
          authFailureBurstThreshold: 3,
          authFailureBurstWindowMs: 60_000,
          bulkOperationDocumentThreshold: 1_000,
        },
      },
      emit: () => {},
    });

    const callsAtStop = (redisDataSource.poll as ReturnType<typeof vi.fn>).mock.calls.length;
    stop();

    await vi.advanceTimersByTimeAsync(100);

    expect((redisDataSource.poll as ReturnType<typeof vi.fn>).mock.calls.length).toBe(callsAtStop);
  });

  it('calling start() twice without stop() does not double-poll', async () => {
    const redisDataSource = fakeRedisDataSource(false);
    const mongoDataSource = fakeMongoDataSource();

    start({ redisDataSource, mongoDataSource, emit: () => {} });
    start({ redisDataSource, mongoDataSource, emit: () => {} });

    await vi.waitFor(() => {
      expect(redisDataSource.poll).toHaveBeenCalled();
    });
    await new Promise((resolve) => setImmediate(resolve));

    expect((redisDataSource.poll as ReturnType<typeof vi.fn>).mock.calls.length).toBe(1);
  });

  it('defaults to the Null data sources (no exposure, no findings) when none is supplied', async () => {
    const emitted: WatchdogEvent[] = [];

    start({ emit: (event) => emitted.push(event) });

    // Give the immediate tick a turn to resolve against the Null data sources.
    await new Promise((resolve) => setImmediate(resolve));

    expect(emitted).toHaveLength(0);
  });

  it('a poll error is reported via onPollError instead of throwing', async () => {
    const redisDataSource: RedisDataSource = {
      poll: vi.fn().mockRejectedValue(new Error('connection reset')),
    };
    const mongoDataSource = fakeMongoDataSource();
    const errors: Array<{ source: string; error: unknown }> = [];

    start({
      redisDataSource,
      mongoDataSource,
      emit: () => {},
      onPollError: (source, error) => errors.push({ source, error }),
    });

    await vi.waitFor(() => {
      expect(errors).toHaveLength(1);
    });
    expect(errors[0]?.source).toBe('redis');
  });
});
