import { RabbitMQService } from '@claw/shared-rabbitmq';
import {
  EventPattern,
  UserNotificationAudience,
  UserNotificationKind,
  type UserNotificationRequestedPayload,
} from '@claw/shared-types';
import { Injectable, Logger, Optional } from '@nestjs/common';

import {
  HIGHLIGHT_SOURCE_FETCH_NOTICE_KEY_PREFIX,
  HIGHLIGHT_SOURCE_FETCH_NOTICE_LINK,
} from '../constants/highlight-source-fetch-notice.constants';
import type { HighlightSourceFetchCallKind } from '../types/highlight-source-fetch.types';
import { highlightSourceFetchDay } from '../utilities/highlight-source-fetch-day.utility';

/**
 * A call kind whose actor refuses the account's plan is not paid for again until the next UTC day, or
 * until an administrator saves or tests the card: the vendor bills a refused run too. In memory, so a
 * restart costs at most one more refused run. The administrators are told once per kind per day.
 */
@Injectable()
export class HighlightSourceFetchPauseService {
  private readonly logger = new Logger(HighlightSourceFetchPauseService.name);
  private readonly pausedOn = new Map<HighlightSourceFetchCallKind, string>();

  constructor(@Optional() private readonly rabbit?: RabbitMQService) {}

  isPaused(kind: HighlightSourceFetchCallKind): boolean {
    return this.pausedOn.get(kind) === highlightSourceFetchDay();
  }

  clear(): void {
    this.pausedOn.clear();
  }

  /** Never throws: a notice that cannot be sent leaves the pause in place. */
  async pause(kind: HighlightSourceFetchCallKind): Promise<void> {
    if (this.isPaused(kind)) return;
    const day = highlightSourceFetchDay();
    this.pausedOn.set(kind, day);
    this.logger.warn(`source fetch ${kind} paused until the next UTC day: plan limit`);
    const notification: UserNotificationRequestedPayload = {
      dedupeKey: `${HIGHLIGHT_SOURCE_FETCH_NOTICE_KEY_PREFIX}${kind}:${day}`,
      userId: '',
      audience: UserNotificationAudience.ADMINS,
      kind: UserNotificationKind.HIGHLIGHT_SOURCE_FETCH_LIMITED,
      link: HIGHLIGHT_SOURCE_FETCH_NOTICE_LINK,
      params: {},
    };
    try {
      await this.rabbit?.publishConfirmed(EventPattern.USER_NOTIFICATION_REQUESTED, notification);
    } catch {
      this.logger.warn('source fetch plan limit notice was not accepted');
    }
  }
}
