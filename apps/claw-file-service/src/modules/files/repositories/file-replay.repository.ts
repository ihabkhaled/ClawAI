import { createHash } from 'node:crypto';

import { Injectable } from '@nestjs/common';
import type { ZodType } from 'zod';

import { RedisService } from '../../../infrastructure/redis/redis.service';
import { FILE_REPLAY_KEY_PREFIX } from '../constants/file-slot.constants';

/** The answer of a finished file job, kept for a while so a repeated delivery gets the same files. */
@Injectable()
export class FileReplayRepository {
  constructor(private readonly redis: RedisService) {}

  async save(
    userId: string,
    requestId: string,
    answer: unknown,
    ttlSeconds: number,
  ): Promise<void> {
    await this.redis.set(this.key(userId, requestId), JSON.stringify(answer), ttlSeconds);
  }

  /** Null when nothing is kept, or not in the asked shape. */
  async find<T>(userId: string, requestId: string, schema: ZodType<T>): Promise<T | null> {
    const raw = await this.redis.get(this.key(userId, requestId));
    return raw === null ? null : (schema.safeParse(JSON.parse(raw)).data ?? null);
  }

  /** Bound to the user: another account that sends the same request id finds nothing. */
  private key(userId: string, requestId: string): string {
    const digest = createHash('sha256')
      .update(JSON.stringify([userId, requestId]))
      .digest('hex');
    return `${FILE_REPLAY_KEY_PREFIX}${digest}`;
  }
}
