import { Injectable, Logger } from '@nestjs/common';
import { HighlightErrorCode } from '@claw/shared-types';

import { HighlightPublicationStatus } from '../../../../generated/prisma';
import { highlightQuotaDay } from '../../contracts/utilities/highlight-quota-day.utility';
import { highlightActivePublishAt } from '../../shared/utilities/highlight-active-publish-at.utility';
import {
  HIGHLIGHT_APP_HOLD_MS,
  HIGHLIGHT_CHANNEL_HOLD_MS,
  HIGHLIGHT_PROCESSING_FIRST_POLL_MS,
} from '../constants/highlight-youtube-upload.constants';
import { HighlightQuotaReservation } from '../enums/highlight-quota-reservation.enum';
import { HighlightSessionResultKind } from '../enums/highlight-session-result-kind.enum';
import { HighlightYoutubeFailure } from '../enums/highlight-youtube-failure.enum';
import { HighlightUploadQueueRepository } from '../repositories/highlight-upload-queue.repository';
import { HighlightYoutubeAccountRepository } from '../repositories/highlight-youtube-account.repository';
import { HighlightYoutubeQuotaRepository } from '../repositories/highlight-youtube-quota.repository';
import type { HighlightRemoteVideo } from '../types/highlight-google.types';
import type { HighlightPublicationPatch } from '../types/highlight-publication.types';
import type { HighlightSessionResult, HighlightUploadRun } from '../types/highlight-upload.types';
import {
  highlightEndedPatch,
  highlightProcessingVerdict,
  highlightReleasePatch,
  highlightRemoteVisibility,
  highlightUploadedPatch,
  isHighlightFinalDispatched,
} from '../utilities/highlight-publication-state.utility';
import { highlightKeptVisibility } from '../utilities/highlight-publish-schedule.utility';
import { highlightFailureEnd } from '../utilities/highlight-upload-failure.utility';
import {
  highlightNextQuotaReset,
  highlightRequeueAt,
} from '../utilities/highlight-upload-schedule.utility';
import { HighlightPublicationEventService } from './highlight-publication-event.service';
import { HighlightYoutubeReauthService } from './highlight-youtube-reauth.service';

/**
 * What happens to a claimed upload when its run ends. Every write names the lease, so a holder
 * that lost it changes nothing.
 */
@Injectable()
export class HighlightUploadOutcomeService {
  private readonly logger = new Logger(HighlightUploadOutcomeService.name);

  constructor(
    private readonly queue: HighlightUploadQueueRepository,
    private readonly quota: HighlightYoutubeQuotaRepository,
    private readonly accounts: HighlightYoutubeAccountRepository,
    private readonly reauth: HighlightYoutubeReauthService,
    private readonly events: HighlightPublicationEventService,
  ) {}

  async settle(run: HighlightUploadRun, result: HighlightSessionResult): Promise<void> {
    switch (result.kind) {
      case HighlightSessionResultKind.COMPLETED: {
        return this.uploaded(run, result.video);
      }
      case HighlightSessionResultKind.OUTCOME_UNKNOWN: {
        return this.unknown(run);
      }
      case HighlightSessionResultKind.FAILED: {
        return this.failure(run, result.failure);
      }
      case HighlightSessionResultKind.INTERRUPTED: {
        return this.later(run);
      }
      case HighlightSessionResultKind.STOPPED: {
        return this.release(run, null, null, false);
      }
      case HighlightSessionResultKind.ASSET_MISSING: {
        return this.fail(run, HighlightErrorCode.HIGHLIGHT_ASSET_MISSING);
      }
      case HighlightSessionResultKind.LEASE_LOST:
      case HighlightSessionResultKind.REFUSED:
      case HighlightSessionResultKind.EXPIRED: {
        return;
      }
    }
  }

  fail(run: HighlightUploadRun, errorCode: HighlightErrorCode): Promise<void> {
    return this.apply(
      run,
      highlightEndedPatch(HighlightPublicationStatus.FAILED, errorCode, new Date()),
    );
  }

  /** YouTube may have the video: the user checks, and only the user can send it again. */
  unknown(run: HighlightUploadRun): Promise<void> {
    this.logger.warn(`publication ${run.row.id}: upload outcome unknown, not retried`);
    return this.apply(
      run,
      highlightEndedPatch(
        HighlightPublicationStatus.OUTCOME_UNKNOWN,
        HighlightErrorCode.HIGHLIGHT_YOUTUBE_OUTCOME_UNKNOWN,
        new Date(),
      ),
    );
  }

  /** Back in the queue with the session, after a wait that grows with the item's age. */
  later(run: HighlightUploadRun, errorCode: HighlightErrorCode | null = null): Promise<void> {
    return this.release(run, errorCode, highlightRequeueAt(run.row.createdAt, new Date()), false);
  }

  async quotaRefused(run: HighlightUploadRun, refusal: HighlightQuotaReservation): Promise<void> {
    const errorCode =
      refusal === HighlightQuotaReservation.USER_FULL
        ? HighlightErrorCode.HIGHLIGHT_YOUTUBE_DAILY_LIMIT
        : HighlightErrorCode.HIGHLIGHT_YOUTUBE_QUOTA_EXHAUSTED;
    await this.release(run, errorCode, highlightNextQuotaReset(new Date()), true);
  }

  async failure(run: HighlightUploadRun, failure: HighlightYoutubeFailure): Promise<void> {
    const ended = highlightFailureEnd(failure);
    if (ended !== null) return this.fail(run, ended);
    switch (failure) {
      case HighlightYoutubeFailure.AUTH: {
        return this.holdForReauth(run);
      }
      case HighlightYoutubeFailure.PROJECT_QUOTA: {
        return this.projectExhausted(run);
      }
      case HighlightYoutubeFailure.CHANNEL_LIMIT: {
        return this.channelLimit(run);
      }
      case HighlightYoutubeFailure.APP: {
        this.logger.error('YouTube refused the Google app: check the admin configuration');
        return this.release(
          run,
          HighlightErrorCode.HIGHLIGHT_YOUTUBE_NOT_CONFIGURED,
          new Date(Date.now() + HIGHLIGHT_APP_HOLD_MS),
          false,
        );
      }
      default: {
        return this.later(run);
      }
    }
  }

  private async uploaded(run: HighlightUploadRun, video: HighlightRemoteVideo): Promise<void> {
    const now = new Date();
    const verdict = highlightProcessingVerdict(video);
    await this.apply(
      run,
      highlightUploadedPatch({
        videoId: video.id,
        verdict,
        visibility: highlightKeptVisibility(
          highlightActivePublishAt(run.row),
          highlightRemoteVisibility(video.privacyStatus),
          now,
        ),
        totalBytes: run.row.totalBytes ?? 0n,
        nextPollAt: new Date(now.getTime() + HIGHLIGHT_PROCESSING_FIRST_POLL_MS),
        now,
      }),
    );
  }

  /** The channel is marked and the user told; the upload waits for a new connection. */
  private async holdForReauth(run: HighlightUploadRun): Promise<void> {
    const account =
      run.row.accountId === null ? null : await this.accounts.findById(run.row.accountId);
    if (account !== null) await this.reauth.require(account);
    await this.release(run, HighlightErrorCode.HIGHLIGHT_YOUTUBE_REAUTH_REQUIRED, null, false);
  }

  private async projectExhausted(run: HighlightUploadRun): Promise<void> {
    await this.quota.exhaustProject(
      highlightQuotaDay(new Date()),
      run.gate.policy.youtubeDailyInsertCap,
    );
    await this.quotaRefused(run, HighlightQuotaReservation.PROJECT_FULL);
  }

  private async channelLimit(run: HighlightUploadRun): Promise<void> {
    const until = new Date(Date.now() + HIGHLIGHT_CHANNEL_HOLD_MS);
    const errorCode = HighlightErrorCode.HIGHLIGHT_YOUTUBE_DAILY_LIMIT;
    await this.release(run, errorCode, until, true);
    if (run.row.accountId !== null) {
      await this.queue.holdAccount(run.row.accountId, errorCode, until);
    }
  }

  private release(
    run: HighlightUploadRun,
    errorCode: HighlightErrorCode | null,
    nextAttemptAt: Date | null,
    waitingForQuota: boolean,
  ): Promise<void> {
    return this.apply(run, highlightReleasePatch({ errorCode, nextAttemptAt, waitingForQuota }));
  }

  private async apply(run: HighlightUploadRun, patch: HighlightPublicationPatch): Promise<void> {
    if (await this.queue.write(run.fence, patch)) {
      await this.events.announce(run.row.id);
    } else if (isHighlightFinalDispatched(run.row)) {
      this.logger.warn(`publication ${run.row.id}: lease lost with the last chunk sent`);
    }
  }
}
