import { randomUUID } from 'node:crypto';

import { Inject, Injectable } from '@nestjs/common';
import type Redis from 'ioredis';

import { LIVE_REDIS_CLIENT } from '../../../../infrastructure/redis/constants/redis.constants';
import { LIVE_LOCK_RELEASE_SCRIPT } from '../../../sessions/constants/live-session.constants';
import type { HighlightSweepLock } from '../types/highlight-sweep-lock.types';

/** The lock of the API and `all` roles: one replica at a time, over Redis. */
@Injectable()
export class HighlightRedisSweepLockService implements HighlightSweepLock {
  constructor(@Inject(LIVE_REDIS_CLIENT) private readonly redis: Redis) {}

  async acquire(key: string, ttlMs: number): Promise<(() => Promise<void>) | null> {
    const token = randomUUID();
    const locked = await this.redis.set(key, token, 'PX', ttlMs, 'NX');
    if (locked !== 'OK') return null;
    return async () => {
      await this.redis.eval(LIVE_LOCK_RELEASE_SCRIPT, 1, key, token);
    };
  }
}
