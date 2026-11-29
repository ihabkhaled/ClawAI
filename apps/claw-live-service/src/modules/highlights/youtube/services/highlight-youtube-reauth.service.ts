import { Injectable, Logger } from '@nestjs/common';
import { RabbitMQService } from '@claw/shared-rabbitmq';
import {
  EventPattern,
  UserNotificationKind,
  type UserNotificationRequestedPayload,
} from '@claw/shared-types';

import {
  HIGHLIGHT_YOUTUBE_REAUTH_KEY_PREFIX,
  HIGHLIGHT_YOUTUBE_REAUTH_LINK,
} from '../constants/highlight-youtube.constants';
import { HighlightYoutubeAccountRepository } from '../repositories/highlight-youtube-account.repository';
import type { HighlightStoredAccount } from '../types/highlight-youtube-account.types';

/**
 * A grant that stopped working: the channel is marked, its waiting uploads are held and the user is
 * told once per grant (the notification carries no channel name).
 */
@Injectable()
export class HighlightYoutubeReauthService {
  private readonly logger = new Logger(HighlightYoutubeReauthService.name);

  constructor(
    private readonly accounts: HighlightYoutubeAccountRepository,
    private readonly rabbit: RabbitMQService,
  ) {}

  async require(account: HighlightStoredAccount): Promise<void> {
    if (!(await this.accounts.markReauth(account.id, account.tokenVersion))) return;
    const notification: UserNotificationRequestedPayload = {
      dedupeKey: `${HIGHLIGHT_YOUTUBE_REAUTH_KEY_PREFIX}${account.id}:${String(account.tokenVersion)}`,
      userId: account.userId,
      kind: UserNotificationKind.YOUTUBE_REAUTH_REQUIRED,
      link: HIGHLIGHT_YOUTUBE_REAUTH_LINK,
      params: {},
    };
    try {
      await this.rabbit.publishConfirmed(EventPattern.USER_NOTIFICATION_REQUESTED, notification);
    } catch {
      this.logger.warn(`reconnect notice for channel link ${account.id} was not accepted`);
    }
  }
}
