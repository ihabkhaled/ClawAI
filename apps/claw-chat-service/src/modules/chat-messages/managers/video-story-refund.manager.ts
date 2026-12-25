import {
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
  Optional,
} from '@nestjs/common';
import { CachedSettingsReader } from '@claw/shared-settings';

import { VideoStoryRefundState } from '../../../generated/prisma';
import { AppConfig } from '../../../app/config/app.config';
import { buildInterServiceAuthHeader, httpRequest } from '../../../common/utilities';
import { chatSettingsRegistry } from '../../tunable-settings/settings/chat.settings';
import { readChatSetting } from '../../tunable-settings/utilities/chat-setting-reader.utility';
import {
  DIRECTOR_REFUND_LOOKBACK_MS,
  DIRECTOR_REFUND_PATH,
  DIRECTOR_REFUND_REASON,
  DIRECTOR_REFUND_WINDOW_MS,
} from '../constants/director-charges.constants';
import { MEDIA_READ_TIMEOUT_MS } from '../constants/media-tools.constants';
import { VideoStoryRefundRepository } from '../repositories/video-story-refund.repository';
import type { VideoStoryRefundRecord } from '../types/director-charges.types';

/**
 * Gives back the credit of a video story the platform pays for. The refund is written down first and sent with the
 * same request ids until auth-service books it, at most the set number of times; auth books a hold once, so a
 * repeat (or two replicas sweeping one row) moves no money twice. A row left FAILED is settled by hand.
 */
@Injectable()
export class VideoStoryRefundManager implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(VideoStoryRefundManager.name);
  private timer: NodeJS.Timeout | undefined;

  constructor(
    private readonly repository: VideoStoryRefundRepository,
    @Optional() private readonly settings?: CachedSettingsReader,
  ) {}

  onModuleInit(): void {
    this.schedule();
  }

  onModuleDestroy(): void {
    clearTimeout(this.timer);
  }

  /**
   * Gives one story back, within the user's hourly limit. False = not given back (over the limit, or the limit
   * could not be read), so the story is charged and counted like any answer.
   */
  async refund(userId: string, requestIds: string[]): Promise<boolean> {
    const [id] = requestIds;
    if (id === undefined) return true;
    const limit = readChatSetting(
      this.settings,
      chatSettingsRegistry.settings.videoStoryRefundsPerHour,
    );
    const record: VideoStoryRefundRecord = {
      id,
      userId,
      requestIds,
      state: VideoStoryRefundState.PENDING,
      attempts: 0,
      createdAt: new Date(),
    };
    try {
      const since = new Date(record.createdAt.getTime() - DIRECTOR_REFUND_WINDOW_MS);
      const claim = await this.repository.claim(record, since, limit);
      if (claim !== 'claimed') return claim === 'known';
    } catch (error: unknown) {
      this.warn('claim', error);
      return false;
    }
    await this.attempt(record);
    return true;
  }

  /** Sends again every refund auth-service has not booked, oldest first. */
  async sweep(): Promise<void> {
    try {
      const batch = readChatSetting(
        this.settings,
        chatSettingsRegistry.settings.paygFinalizeReplayBatchSize,
      );
      for (const record of await this.repository.listPending(batch)) {
        await this.attempt(record);
      }
    } catch (error: unknown) {
      this.warn('sweep', error);
    }
  }

  private schedule(): void {
    const wait = readChatSetting(
      this.settings,
      chatSettingsRegistry.settings.videoStoryRefundRetryIntervalMs,
    );
    this.timer = setTimeout(() => void this.sweep().finally(() => this.schedule()), wait);
    this.timer.unref();
  }

  private async attempt(record: VideoStoryRefundRecord): Promise<void> {
    const booked = await this.send(record);
    const attempts = record.attempts + 1;
    const limit = readChatSetting(
      this.settings,
      chatSettingsRegistry.settings.videoStoryRefundMaxAttempts,
    );
    let state: VideoStoryRefundState = booked
      ? VideoStoryRefundState.DONE
      : VideoStoryRefundState.PENDING;
    if (!booked && attempts >= limit) {
      state = VideoStoryRefundState.FAILED;
      this.logger.error(
        `story refund gave up, settle by hand user=${record.userId} id=${record.id}`,
      );
    }
    try {
      await this.repository.save(record.id, state, attempts);
    } catch (error: unknown) {
      this.warn('save', error);
    }
  }

  /** True once auth-service says nothing is left to give back; an open hold answers `pending`. */
  private async send(record: VideoStoryRefundRecord): Promise<boolean> {
    try {
      const response = await httpRequest<{ pending?: boolean }>({
        url: `${AppConfig.get().AUTH_SERVICE_URL}${DIRECTOR_REFUND_PATH}`,
        method: 'POST',
        headers: { Authorization: buildInterServiceAuthHeader() },
        body: {
          userId: record.userId,
          since: new Date(record.createdAt.getTime() - DIRECTOR_REFUND_LOOKBACK_MS).toISOString(),
          requestIds: record.requestIds,
          reason: DIRECTOR_REFUND_REASON,
        },
        timeoutMs: MEDIA_READ_TIMEOUT_MS,
      });
      return response.ok && response.data.pending !== true;
    } catch (error: unknown) {
      this.warn('send', error);
      return false;
    }
  }

  private warn(step: string, error: unknown): void {
    this.logger.warn(
      `story refund ${step} failed: ${error instanceof Error ? error.name : 'unknown'}`,
    );
  }
}
