import { Injectable } from '@nestjs/common';

import { RedisService } from '../../../infrastructure/redis/redis.service';
import {
  FILE_DELETE_CLAIM_SCRIPT,
  FILE_DELETE_TOKEN_KEY_PREFIX,
} from '../constants/file-turn.constants';

/**
 * The confirmation token of a prepared delete, kept on the server for as long as file-service honours
 * it. It never reaches a message, a client or a model; one claim takes it.
 */
@Injectable()
export class FileDeleteTokenStore {
  constructor(private readonly redis: RedisService) {}

  async keep(userId: string, requestId: string, token: string, ttlSeconds: number): Promise<void> {
    await this.redis.set(this.key(userId, requestId), token, Math.max(1, Math.floor(ttlSeconds)));
  }

  /** The token, once. Null when it was used, cancelled or has expired. */
  async claim(userId: string, requestId: string): Promise<string | null> {
    const token = await this.redis.evalFailFast(
      FILE_DELETE_CLAIM_SCRIPT,
      [this.key(userId, requestId)],
      [],
    );
    return typeof token === 'string' ? token : null;
  }

  private key(userId: string, requestId: string): string {
    return `${FILE_DELETE_TOKEN_KEY_PREFIX}${userId}:${requestId}`;
  }
}
