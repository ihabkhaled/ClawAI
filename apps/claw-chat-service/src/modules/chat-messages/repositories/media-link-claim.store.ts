import { Injectable } from '@nestjs/common';

import { RedisService } from '../../../infrastructure/redis/redis.service';
import {
  MEDIA_LINK_CLAIM_DONE_SCRIPT,
  MEDIA_LINK_CLAIM_DONE_TTL_SECONDS,
  MEDIA_LINK_CLAIM_KEY_PREFIX,
  MEDIA_LINK_CLAIM_PENDING_TTL_SECONDS,
  MEDIA_LINK_CLAIM_RELEASE_SCRIPT,
  MEDIA_LINK_CLAIM_SCRIPT,
} from '../constants/media-link-claim.constants';

/**
 * One download per video per thread across every chat-service replica (prod runs 4), so two quick sends do not bill
 * one video twice (ADR-271). THROWS when Redis cannot answer: the caller then starts no paid download.
 */
@Injectable()
export class MediaLinkClaimStore {
  constructor(private readonly redis: RedisService) {}

  /** Null when this send now owns the download; else `pending` or the file another send downloaded. */
  async claim(threadId: string, address: string): Promise<string | null> {
    const held = await this.redis.evalFailFast(
      MEDIA_LINK_CLAIM_SCRIPT,
      [this.key(threadId, address)],
      [String(MEDIA_LINK_CLAIM_PENDING_TTL_SECONDS)],
    );
    return typeof held === 'string' ? held : null;
  }

  async done(threadId: string, address: string, fileId: string): Promise<void> {
    await this.redis.evalFailFast(
      MEDIA_LINK_CLAIM_DONE_SCRIPT,
      [this.key(threadId, address)],
      [fileId, String(MEDIA_LINK_CLAIM_DONE_TTL_SECONDS)],
    );
  }

  async release(threadId: string, address: string): Promise<void> {
    await this.redis.evalFailFast(
      MEDIA_LINK_CLAIM_RELEASE_SCRIPT,
      [this.key(threadId, address)],
      [],
    );
  }

  private key(threadId: string, address: string): string {
    return `${MEDIA_LINK_CLAIM_KEY_PREFIX}${threadId}:${address}`;
  }
}
