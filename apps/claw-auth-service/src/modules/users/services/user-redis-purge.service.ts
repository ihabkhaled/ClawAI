import { Injectable, Logger } from '@nestjs/common';
import { RedisService } from '../../../infrastructure/redis/redis.service';
import {
  USER_REDIS_PURGE_MAX_ITERATIONS,
  USER_REDIS_PURGE_SCAN_COUNT,
  USER_REDIS_PURGE_TIMEOUT_MS,
} from '../constants/user-deletion-outbox.constants';
import { userRedisKeyPrefixes } from '../utilities/user-redis-keys.utility';

/**
 * Removes the quota counters and holds a deleted account left in Redis (ADR-293). Best effort and
 * bounded: Redis down or slow never holds up the deletion or its event; the counters also carry TTLs,
 * and the purge runs again with each re-delivery of the event.
 */
@Injectable()
export class UserRedisPurgeService {
  private readonly logger = new Logger(UserRedisPurgeService.name);

  constructor(private readonly redis: RedisService) {}

  /** Returns how many keys were removed, or -1 when Redis did not answer in time. Never throws. */
  async purge(userId: string): Promise<number> {
    try {
      return await this.withTimeout(this.removeKeys(userId));
    } catch {
      this.logger.warn('purge: user counters could not be cleared this time');
      return -1;
    }
  }

  private async removeKeys(userId: string): Promise<number> {
    let removed = 0;
    for (const prefix of userRedisKeyPrefixes(userId)) {
      removed += await this.redis.deleteByPrefix(
        prefix,
        USER_REDIS_PURGE_MAX_ITERATIONS,
        USER_REDIS_PURGE_SCAN_COUNT,
      );
    }
    return removed;
  }

  private async withTimeout<T>(work: Promise<T>): Promise<T> {
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => {
        reject(new Error('redis purge timed out'));
      }, USER_REDIS_PURGE_TIMEOUT_MS);
    });
    try {
      return await Promise.race([work, timeout]);
    } finally {
      if (timer) clearTimeout(timer);
    }
  }
}
