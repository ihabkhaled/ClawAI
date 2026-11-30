import { Inject, Injectable } from '@nestjs/common';
import type Redis from 'ioredis';

import { LIVE_REDIS_CLIENT } from '../../../../infrastructure/redis/constants/redis.constants';
import {
  HIGHLIGHT_GATEWAY_COUNTER_KEY_PREFIX,
  HIGHLIGHT_GATEWAY_COUNTER_TTL_SECONDS,
} from '../constants/highlight-gateway.constants';

/**
 * Per-job counts of platform-paid searches and speech calls, in the API's Redis, which the worker
 * cannot reach with a credential. A Redis failure throws: an uncountable call is not made.
 */
@Injectable()
export class HighlightGatewayCounterService {
  constructor(@Inject(LIVE_REDIS_CLIENT) private readonly redis: Redis) {}

  /** Counts one more and answers whether it is still within `ceiling`. */
  async admit(kind: string, jobId: string, ceiling: number): Promise<boolean> {
    const key = `${HIGHLIGHT_GATEWAY_COUNTER_KEY_PREFIX}${kind}:${jobId}`;
    const used = await this.redis.incr(key);
    if (used === 1) await this.redis.expire(key, HIGHLIGHT_GATEWAY_COUNTER_TTL_SECONDS);
    return used <= ceiling;
  }
}
