import { randomUUID } from 'node:crypto';

import {
  REDIS_THROTTLER_BLOCK_KEY_SUFFIX,
  REDIS_THROTTLER_INCREMENT_LUA,
  REDIS_THROTTLER_KEY_PREFIX,
} from './redis-throttler-storage.constants';

/** The slice of a Redis client this storage needs. Matches every service's own `eval`-capable port. */
export interface ThrottlerEvalClient {
  eval(script: string, numberOfKeys: number, ...values: string[]): Promise<unknown>;
}

/**
 * Structurally `ThrottlerStorageRecord` from `@nestjs/throttler`. Declared here, like
 * `ClawThrottlerOptions`, so this package takes no runtime dependency on that library.
 */
export interface ClawThrottlerStorageRecord {
  totalHits: number;
  timeToExpire: number;
  isBlocked: boolean;
  timeToBlockExpire: number;
}

/** Structurally `ThrottlerStorage`. */
export interface ClawThrottlerStorage {
  increment(
    key: string,
    ttl: number,
    limit: number,
    blockDuration: number,
    throttlerName: string,
  ): Promise<ClawThrottlerStorageRecord>;
}

export interface RedisThrottlerStorageOptions {
  /** Defaults to a `console.warn`-based logger. */
  readonly onRedisError?: (error: unknown, key: string) => void;
}

/**
 * A `ThrottlerStorage` backed by Redis, so the hit counter is shared across every replica of a
 * service instead of living in each replica's own process memory
 * (docs/11-runbooks/pentest-findings-2026-12-05-local-dos-resilience.md §1).
 *
 * Fails OPEN on a Redis error: this is a resilience/availability guard, not a money or auth gate
 * (same stance as the generation-concurrency cap and the provider circuit breaker) — the real
 * `ThrottlerGuard` has no try/catch around `storage.increment`, so a Redis hiccup would otherwise
 * turn into an uncaught 500 on every request.
 */
export function createRedisThrottlerStorage(
  client: ThrottlerEvalClient,
  options: RedisThrottlerStorageOptions = {},
): ClawThrottlerStorage {
  const onRedisError =
    options.onRedisError ??
    ((error: unknown, key: string): void => {
      console.warn(
        `Throttler storage unavailable, allowing the request: key=${key} error=${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    });

  return {
    async increment(
      key: string,
      ttl: number,
      limit: number,
      blockDuration: number,
      throttlerName: string,
    ): Promise<ClawThrottlerStorageRecord> {
      const hitsKey = `${REDIS_THROTTLER_KEY_PREFIX}${throttlerName}:${key}`;
      const blockKey = `${hitsKey}${REDIS_THROTTLER_BLOCK_KEY_SUFFIX}`;
      try {
        const raw = await client.eval(
          REDIS_THROTTLER_INCREMENT_LUA,
          2,
          hitsKey,
          blockKey,
          String(Date.now()),
          String(ttl),
          String(limit),
          String(blockDuration),
          randomUUID(),
        );
        const [totalHits, isBlocked, timeToBlockExpireMs] = Array.isArray(raw) ? raw : [0, 0, 0];
        return {
          totalHits: Number(totalHits),
          timeToExpire: Math.ceil(ttl / 1000),
          isBlocked: Number(isBlocked) === 1,
          timeToBlockExpire: Math.ceil(Number(timeToBlockExpireMs) / 1000),
        };
      } catch (error) {
        onRedisError(error, key);
        return {
          totalHits: 1,
          timeToExpire: Math.ceil(ttl / 1000),
          isBlocked: false,
          timeToBlockExpire: 0,
        };
      }
    },
  };
}
