import { randomUUID } from 'node:crypto';

import { emitWatchdogEvent, type WatchdogEvent } from '../../shared/event-bus';
import { reportWatcherActive, reportWatcherIdle } from '../../self-protection/watcher-reporter';
import {
  loadDbRedisMongoWatcherConfig,
  loadDbTargetsConfig,
  type DbRedisMongoWatcherConfig,
} from './config';
import { MongoLiveDataSource } from './mongo-live-data-source';
import { RedisLiveDataSource } from './redis-live-data-source';
import { NullMongoDataSource, NullRedisDataSource } from './data-source';
import { MongoWatcherEvaluator } from './mongo-watcher';
import { RedisWatcherEvaluator } from './redis-watcher';
import type { DbWatcherFinding, MongoDataSource, RedisDataSource } from './types';

export type {
  RedisDataSource,
  MongoDataSource,
  RedisPoll,
  MongoPoll,
  DbWatcherFinding,
} from './types';
export type { DbRedisMongoWatcherConfig } from './config';
export { MongoLiveDataSource } from './mongo-live-data-source';
export { RedisLiveDataSource } from './redis-live-data-source';
export {
  FakeMongoDataSource,
  FakeRedisDataSource,
  NullMongoDataSource,
  NullRedisDataSource,
} from './data-source';

export interface DbRedisMongoWatcherDeps {
  /** Defaults to `NullRedisDataSource` so `start()` never opens a real Redis connection by accident. */
  redisDataSource?: RedisDataSource;
  /** Defaults to `NullMongoDataSource` so `start()` never opens a real Mongo connection by accident. */
  mongoDataSource?: MongoDataSource;
  config?: DbRedisMongoWatcherConfig;
  /** Injectable for tests; defaults to the real shared event bus. */
  emit?: (event: WatchdogEvent) => void;
  /** Injectable id generator for deterministic tests. */
  idFactory?: () => string;
  /** Called with any poll error instead of throwing out of the interval loop. */
  onPollError?: (source: 'redis' | 'mongo', error: unknown) => void;
}

function toWatchdogEvent(finding: DbWatcherFinding, idFactory: () => string): WatchdogEvent {
  return {
    id: idFactory(),
    domain: finding.domain,
    severity: finding.severity,
    source: finding.source,
    detectedAt: finding.detectedAt.toISOString(),
    summary: finding.summary,
    rawEvidence: { ...finding.evidence, kind: finding.kind },
  };
}

function buildRedisSource(url: string): RedisDataSource {
  try {
    return new RedisLiveDataSource(url);
  } catch {
    return new NullRedisDataSource();
  }
}

/** Module-scoped state is held as one mutable object so no binding here needs `let`. */
const watcherState: { timer: ReturnType<typeof setInterval> | null } = { timer: null };

/**
 * Starts polling both data sources on an interval, evaluating each poll and
 * emitting a `WatchdogEvent` per finding. Idempotent: calling `start()`
 * again while already running is a no-op — call `stop()` first to restart
 * with new deps. Real `RedisDataSource`/`MongoDataSource` wiring belongs in
 * the service's composition layer; this watcher never constructs one.
 */
export function start(deps: DbRedisMongoWatcherDeps = {}): void {
  if (watcherState.timer) return;

  const config = deps.config ?? loadDbRedisMongoWatcherConfig();
  const emit = deps.emit ?? emitWatchdogEvent;
  const idFactory = deps.idFactory ?? randomUUID;
  const targets = loadDbTargetsConfig();
  const redisDataSource =
    deps.redisDataSource ??
    (targets.redisUrl === null ? new NullRedisDataSource() : buildRedisSource(targets.redisUrl));
  const mongoDataSource =
    deps.mongoDataSource ??
    (targets.mongoUrls.length === 0
      ? new NullMongoDataSource()
      : new MongoLiveDataSource(targets.mongoUrls));

  const redisEvaluator = new RedisWatcherEvaluator(config);
  const mongoEvaluator = new MongoWatcherEvaluator(config);

  const bothUnconfigured =
    redisDataSource instanceof NullRedisDataSource &&
    mongoDataSource instanceof NullMongoDataSource;

  const failures = new Map<'redis' | 'mongo', string>();
  const onError = (source: 'redis' | 'mongo', error: unknown): void => {
    failures.set(source, error instanceof Error ? error.message : String(error));
    deps.onPollError?.(source, error);
  };

  const reportHeartbeat = (): void => {
    if (bothUnconfigured) {
      reportWatcherIdle(
        'db-redis-mongo',
        'source-not-configured',
        'No Redis or Mongo data source is configured, so nothing is read.',
      );
    } else if (failures.size > 0) {
      reportWatcherIdle(
        'db-redis-mongo',
        'input-unreadable:redis-mongo',
        `Cannot read: ${[...failures.entries()].map(([name, why]) => `${name} (${why})`).join('; ')}`.slice(
          0,
          300,
        ),
      );
    } else {
      reportWatcherActive('db-redis-mongo', 'Reading Redis and Mongo activity.');
    }
  };

  const tick = async (): Promise<void> => {
    failures.clear();
    try {
      const poll = await redisDataSource.poll();
      for (const finding of redisEvaluator.evaluate(poll)) {
        emit(toWatchdogEvent(finding, idFactory));
      }
    } catch (error) {
      onError('redis', error);
    }

    try {
      const poll = await mongoDataSource.poll();
      for (const finding of mongoEvaluator.evaluate(poll)) {
        emit(toWatchdogEvent(finding, idFactory));
      }
    } catch (error) {
      onError('mongo', error);
    }
    reportHeartbeat();
  };

  watcherState.timer = setInterval(() => {
    void tick();
  }, config.pollIntervalMs);

  // Fire an initial pass immediately rather than waiting a full interval.
  void tick();
}

/** Stops the polling loop started by `start()`. Safe to call when not running. */
export function stop(): void {
  if (watcherState.timer) {
    clearInterval(watcherState.timer);
    watcherState.timer = null;
  }
}
