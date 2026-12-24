import { Inject, Injectable } from '@nestjs/common';
import type Redis from 'ioredis';

import { REDIS_CLIENT } from '../../../infrastructure/redis/constants/redis.constants';
import {
  DELIVERY_MS_PER_SECOND,
  DELIVERY_PENDING_KEY,
  DELIVERY_RATE_KEY,
} from '../constants/delivery.constants';
import type { PendingDelivery } from '../types/delivery.types';

/** Pending confirmations and per-user send counters, both short-lived, in Redis. */
@Injectable()
export class DeliveryRepository {
  constructor(@Inject(REDIS_CLIENT) private readonly redis: Redis) {}

  async savePending(
    userId: string,
    id: string,
    pending: PendingDelivery,
    ttlSeconds: number,
  ): Promise<void> {
    await this.redis.set(this.key(userId, id), JSON.stringify(pending), 'EX', ttlSeconds);
  }

  /** Atomic read and delete: one confirmation sends once. The key holds the owner's id. */
  async takePending(userId: string, id: string): Promise<PendingDelivery | null> {
    const raw = await this.redis.getdel(this.key(userId, id));
    return raw === null ? null : (JSON.parse(raw) as PendingDelivery);
  }

  async discardPending(userId: string, id: string): Promise<void> {
    await this.redis.del(this.key(userId, id));
  }

  /** Counts this send in the current fixed window and returns the new total. */
  async countSend(userId: string, windowSeconds: number): Promise<number> {
    const window = Math.floor(Date.now() / (windowSeconds * DELIVERY_MS_PER_SECOND));
    const key = `${DELIVERY_RATE_KEY}:${userId}:${String(windowSeconds)}:${String(window)}`;
    const total = await this.redis.incr(key);
    await this.redis.expire(key, windowSeconds);
    return total;
  }

  private key(userId: string, id: string): string {
    return `${DELIVERY_PENDING_KEY}:${userId}:${id}`;
  }
}
