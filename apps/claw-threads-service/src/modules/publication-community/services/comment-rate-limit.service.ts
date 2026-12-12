import { HttpException, HttpStatus, Injectable } from '@nestjs/common';
import { CachedSettingsReader } from '@claw/shared-settings';

import {
  COMMENT_RATE_LIMIT_ERROR_CODE,
  COMMENT_RATE_LIMIT_WINDOW_MS,
} from '../constants/comment-rate-limit.constants';
import { threadsSettingsRegistry } from '../../tunable-settings/settings/threads.settings';
import { CommentRateRepository } from '../repositories/comment-rate.repository';

@Injectable()
export class CommentRateLimitService {
  constructor(
    private readonly repository: CommentRateRepository,
    private readonly settings: CachedSettingsReader,
  ) {}

  /**
   * Throws 429 with a coded body when the user already posted the maximum in the window. The maximum is the
   * `threads.commentsPerMinute` setting (rule 76), read on every comment; the window is one minute.
   */
  async assertAllowed(userId: string, now: Date = new Date()): Promise<void> {
    const since = new Date(now.getTime() - COMMENT_RATE_LIMIT_WINDOW_MS);
    const recent = await this.repository.countSince(userId, since);
    if (recent >= this.settings.get(threadsSettingsRegistry.settings.commentsPerMinute)) {
      throw new HttpException(
        {
          statusCode: HttpStatus.TOO_MANY_REQUESTS,
          code: COMMENT_RATE_LIMIT_ERROR_CODE,
          message: 'Too many comments, try again shortly',
          retryAfterSeconds: Math.ceil(COMMENT_RATE_LIMIT_WINDOW_MS / 1000),
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
  }
}
