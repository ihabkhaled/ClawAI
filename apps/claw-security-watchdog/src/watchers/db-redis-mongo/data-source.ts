import type { MongoDataSource, MongoPoll, RedisDataSource, RedisPoll } from './types';

/**
 * Safe default data source: reports "not exposed, nothing observed" on every
 * poll. Used so `start()` never accidentally opens a real Redis connection
 * if a caller forgets to supply one. Real wiring (a Redis client reading
 * `CLIENT LIST`/`INFO`/a `MONITOR` stream, plus an actual external-reachability
 * probe) belongs in the service's composition layer, injected via
 * `DbRedisMongoWatcherDeps.redisDataSource` — never constructed inside this
 * watcher.
 */
export class NullRedisDataSource implements RedisDataSource {
  async poll(): Promise<RedisPoll> {
    const now = new Date();
    return {
      exposure: {
        exposedToOutsideDockerNetwork: false,
        checkedFrom: 'null-data-source',
        evidence: 'no data source configured; exposure unknown, defaulting to not-exposed',
        checkedAt: now,
      },
      clientObservations: [],
      commandObservations: [],
      stats: { usedMemoryBytes: 0, keyCount: 0, timestamp: now },
    };
  }
}

/**
 * In-memory fake Redis data source for tests: queue up poll results and the
 * watcher consumes them one at a time via `poll()`. No network connection
 * involved, ever.
 */
export class FakeRedisDataSource implements RedisDataSource {
  private readonly queue: RedisPoll[] = [];

  queuePoll(poll: RedisPoll): void {
    this.queue.push(poll);
  }

  async poll(): Promise<RedisPoll> {
    const next = this.queue.shift();
    if (!next) {
      return new NullRedisDataSource().poll();
    }
    return next;
  }
}

/** Same safe-default reasoning as `NullRedisDataSource`, for Mongo. */
export class NullMongoDataSource implements MongoDataSource {
  async poll(): Promise<MongoPoll> {
    const now = new Date();
    return {
      exposure: {
        exposedToOutsideDockerNetwork: false,
        checkedFrom: 'null-data-source',
        evidence: 'no data source configured; exposure unknown, defaulting to not-exposed',
        checkedAt: now,
      },
      connectionObservations: [],
      operationObservations: [],
    };
  }
}

/** Same in-memory-queue reasoning as `FakeRedisDataSource`, for Mongo. */
export class FakeMongoDataSource implements MongoDataSource {
  private readonly queue: MongoPoll[] = [];

  queuePoll(poll: MongoPoll): void {
    this.queue.push(poll);
  }

  async poll(): Promise<MongoPoll> {
    const next = this.queue.shift();
    if (!next) {
      return new NullMongoDataSource().poll();
    }
    return next;
  }
}
