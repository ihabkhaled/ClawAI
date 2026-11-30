import { Inject, Injectable } from '@nestjs/common';
import type { Redis } from 'ioredis';

import { LIVE_REDIS_CLIENT } from '../../../../infrastructure/redis/constants/redis.constants';
import {
  HIGHLIGHT_PROBE_COUNTER_KEY_PREFIX,
  HIGHLIGHT_PROBE_COUNTER_TTL_SECONDS,
} from '../constants/highlight-source.constants';

/**
 * How many probes a user has started on one UTC day, shared by every replica. The day is in the key,
 * so the count starts again at midnight and the key goes by itself.
 */
@Injectable()
export class HighlightProbeQuotaRepository {
  constructor(@Inject(LIVE_REDIS_CLIENT) private readonly redis: Redis) {}

  /** The user's count for `day` (`YYYY-MM-DD`, UTC), this probe included. Null when unknown. */
  async countProbe(userId: string, day: string): Promise<number | null> {
    const key = `${HIGHLIGHT_PROBE_COUNTER_KEY_PREFIX}${day}:${userId}`;
    const replies = await this.redis
      .multi()
      .incr(key)
      .expire(key, HIGHLIGHT_PROBE_COUNTER_TTL_SECONDS)
      .exec();
    const count = replies?.[0]?.[1];
    return typeof count === 'number' ? count : null;
  }
}
