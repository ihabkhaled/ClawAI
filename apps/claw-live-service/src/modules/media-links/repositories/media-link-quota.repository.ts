import { Inject, Injectable } from '@nestjs/common';
import type { Redis } from 'ioredis';

import { LIVE_REDIS_CLIENT } from '../../../infrastructure/redis/constants/redis.constants';
import {
  MEDIA_LINK_QUOTA_KEY_PREFIX,
  MEDIA_LINK_QUOTA_TTL_SECONDS,
} from '../constants/media-link.constants';
import type { MediaLinkKind } from '../enums/media-link-kind.enum';

/** What a user has used on one UTC day, shared by every replica. */
@Injectable()
export class MediaLinkQuotaRepository {
  constructor(@Inject(LIVE_REDIS_CLIENT) private readonly redis: Redis) {}

  /** The user's count for `day`, this one included. Null when it cannot be counted. */
  count(kind: MediaLinkKind, userId: string, day: string): Promise<number | null> {
    return this.add(`${kind}:${day}:${userId}`, 1);
  }

  /** The user's stored bytes for `day`, these included. Null when it cannot be counted. */
  addStoredBytes(userId: string, day: string, bytes: number): Promise<number | null> {
    return this.add(`bytes:${day}:${userId}`, bytes);
  }

  private async add(name: string, amount: number): Promise<number | null> {
    const key = `${MEDIA_LINK_QUOTA_KEY_PREFIX}${name}`;
    try {
      const replies = await this.redis
        .multi()
        .incrby(key, amount)
        .expire(key, MEDIA_LINK_QUOTA_TTL_SECONDS)
        .exec();
      const total = replies?.[0]?.[1];
      return typeof total === 'number' ? total : null;
    } catch {
      return null;
    }
  }
}
