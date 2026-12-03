import { randomUUID } from 'node:crypto';

import Redis from 'ioredis';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  HIGHLIGHT_PICK_LEASE_KEY_PREFIX,
  HIGHLIGHT_PICK_LEASE_TTL_MS,
} from '../constants/highlight-pick-lease.constants';
import { HighlightPickLeaseService } from '../services/highlight-pick-lease.service';

// ADR-257 on a REAL Redis: SET NX PX and the release script behave as the fake in
// highlight-billed-pick-turn.spec.ts says they do. Skipped unless HIGHLIGHT_REDIS_SPEC_URL names a
// throwaway or local Redis (never production); every key it writes has a random user id and is
// deleted at the end.
const URL = process.env['HIGHLIGHT_REDIS_SPEC_URL'] ?? '';

describe.skipIf(URL === '')('the pick lease on real Redis', () => {
  let redis: Redis;
  let service: HighlightPickLeaseService;
  const users: string[] = [];
  const user = (): string => {
    const id = `spec-${randomUUID()}`;
    users.push(id);
    return id;
  };
  const key = (userId: string): string => `${HIGHLIGHT_PICK_LEASE_KEY_PREFIX}${userId}`;
  const signal = (): AbortSignal => new AbortController().signal;

  beforeAll(() => {
    redis = new Redis(URL);
    service = new HighlightPickLeaseService(redis);
  });

  afterAll(async () => {
    await redis.del(...users.map(key));
    redis.disconnect();
  });

  it('takes a free turn with a TTL no longer than the bound, and gives it back', async () => {
    const userId = user();

    const give = await service.acquire(userId, signal());

    expect(give).not.toBeNull();
    const ttl = await redis.pttl(key(userId));
    expect(ttl).toBeGreaterThan(0);
    expect(ttl).toBeLessThanOrEqual(HIGHLIGHT_PICK_LEASE_TTL_MS);
    await give?.();
    expect(await redis.exists(key(userId))).toBe(0);
  });

  it('a second pick of the same user waits for the first, a pick of another user does not', async () => {
    const userId = user();
    const first = await service.acquire(userId, signal());
    let secondServedAt = 0;
    const startedAt = Date.now();
    const second = service.acquire(userId, signal()).then((give) => {
      secondServedAt = Date.now();
      return give;
    });
    const other = await service.acquire(user(), signal());

    expect(other).not.toBeNull();
    await new Promise((resolve) => setTimeout(resolve, 600));
    expect(secondServedAt).toBe(0);
    const releasedAt = Date.now();
    await first?.();
    const give = await second;

    expect(give).not.toBeNull();
    expect(secondServedAt).toBeGreaterThanOrEqual(releasedAt);
    expect(secondServedAt - startedAt).toBeGreaterThanOrEqual(600);
    await give?.();
    await other?.();
  });

  it('a release by a holder that no longer owns the key leaves the new owner alone', async () => {
    const userId = user();
    const first = await service.acquire(userId, signal());
    await redis.del(key(userId));
    const second = await service.acquire(userId, signal());

    await first?.();

    expect(await redis.exists(key(userId))).toBe(1);
    await second?.();
    expect(await redis.exists(key(userId))).toBe(0);
  });
});
