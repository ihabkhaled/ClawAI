import { describe, expect, it } from 'vitest';

import {
  FakeMongoDataSource,
  FakeRedisDataSource,
  NullMongoDataSource,
  NullRedisDataSource,
} from '../data-source';

describe('NullRedisDataSource / NullMongoDataSource', () => {
  it('report not-exposed with no observations, never opening a real connection', async () => {
    const redisPoll = await new NullRedisDataSource().poll();
    expect(redisPoll.exposure.exposedToOutsideDockerNetwork).toBe(false);
    expect(redisPoll.clientObservations).toHaveLength(0);
    expect(redisPoll.commandObservations).toHaveLength(0);

    const mongoPoll = await new NullMongoDataSource().poll();
    expect(mongoPoll.exposure.exposedToOutsideDockerNetwork).toBe(false);
    expect(mongoPoll.connectionObservations).toHaveLength(0);
    expect(mongoPoll.operationObservations).toHaveLength(0);
  });
});

describe('FakeRedisDataSource / FakeMongoDataSource', () => {
  it('returns queued polls in order, then falls back to the Null poll once drained', async () => {
    const fake = new FakeRedisDataSource();
    const queued = {
      exposure: {
        exposedToOutsideDockerNetwork: true,
        checkedFrom: 'external-probe',
        evidence: 'TCP connect succeeded',
        checkedAt: new Date('2026-12-05T00:00:00Z'),
      },
      clientObservations: [],
      commandObservations: [],
      stats: { usedMemoryBytes: 1, keyCount: 1, timestamp: new Date('2026-12-05T00:00:00Z') },
    };
    fake.queuePoll(queued);

    await expect(fake.poll()).resolves.toEqual(queued);
    const fallback = await fake.poll();
    expect(fallback.exposure.exposedToOutsideDockerNetwork).toBe(false);
  });

  it('Mongo fake behaves the same way', async () => {
    const fake = new FakeMongoDataSource();
    const queued = {
      exposure: {
        exposedToOutsideDockerNetwork: false,
        checkedFrom: 'external-probe',
        evidence: 'connection refused',
        checkedAt: new Date('2026-12-05T00:00:00Z'),
      },
      connectionObservations: [],
      operationObservations: [],
    };
    fake.queuePoll(queued);

    await expect(fake.poll()).resolves.toEqual(queued);
  });
});
