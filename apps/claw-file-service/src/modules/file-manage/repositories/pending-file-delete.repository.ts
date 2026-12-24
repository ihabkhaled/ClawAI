import { randomBytes } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { RedisService } from '../../../infrastructure/redis/redis.service';
import {
  FILE_MANAGE_CONFIRM_KEY_PREFIX,
  FILE_MANAGE_TOKEN_BYTES,
} from '../constants/file-manage.constants';
import { pendingFileDeleteSchema } from '../dto/pending-file-delete.dto';
import { type PendingFileDelete } from '../types/file-manage.types';

/** A delete waiting for its confirmation: an unguessable token, a short life, used once. */
@Injectable()
export class PendingFileDeleteRepository {
  constructor(private readonly redis: RedisService) {}

  async save(pending: PendingFileDelete, ttlSeconds: number): Promise<string> {
    const token = randomBytes(FILE_MANAGE_TOKEN_BYTES).toString('base64url');
    await this.redis.set(this.key(token), JSON.stringify(pending), ttlSeconds);
    return token;
  }

  async find(token: string): Promise<PendingFileDelete | null> {
    const raw = await this.redis.get(this.key(token));
    return raw === null ? null : pendingFileDeleteSchema.parse(JSON.parse(raw));
  }

  /** True for exactly one caller, however many confirm at once. */
  async consume(token: string, pending: PendingFileDelete): Promise<boolean> {
    return this.redis.deleteIfValue(this.key(token), JSON.stringify(pending));
  }

  private key(token: string): string {
    return `${FILE_MANAGE_CONFIRM_KEY_PREFIX}${token}`;
  }
}
