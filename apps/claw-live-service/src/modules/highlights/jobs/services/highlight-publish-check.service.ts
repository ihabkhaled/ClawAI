import { Injectable } from '@nestjs/common';
import { HighlightErrorCode } from '@claw/shared-types';

import { LivePlatform } from '../../../../generated/prisma';
import { HighlightError } from '../../contracts/errors/highlight.error';
import { HighlightJobRepository } from '../repositories/highlight-job.repository';
import type { HighlightPublishCheckRequest } from '../types/highlight-publish.types';
import { highlightAutoUploadError } from '../utilities/highlight-publish.utility';
import { HighlightYoutubeStatusService } from './highlight-youtube-status.service';

/** The publishing choices of a new job. A job may only ever name the caller's own channel. */
@Injectable()
export class HighlightPublishCheckService {
  constructor(
    private readonly jobs: HighlightJobRepository,
    private readonly youtube: HighlightYoutubeStatusService,
  ) {}

  /** The account id to store, or null. */
  async check(request: HighlightPublishCheckRequest): Promise<string | null> {
    const accountId = request.publish.youtubeAccountId ?? null;
    const accountStatus =
      accountId === null
        ? null
        : await this.jobs.ownedYoutubeAccountStatus(request.userId, accountId);
    if (accountId !== null && accountStatus === null) {
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_YOUTUBE_ACCOUNT_NOT_FOUND);
    }
    if (!request.publish.autoUpload) return accountId;
    const errorCode = highlightAutoUploadError({
      publish: request.publish,
      rightsAccepted: request.rightsAccepted,
      uploadsEnabled: request.uploadsEnabled,
      platform: request.platform,
      // A YouTube link is asked with the own-channel rule (ADR-260): the video's owner is proven when
      // the job finishes, so AVAILABLE only means "a working connected channel exists".
      availability: await this.youtube.availability(
        request.userId,
        request.platform,
        request.platform === LivePlatform.YOUTUBE,
      ),
      accountStatus,
    });
    if (errorCode !== null) throw new HighlightError(errorCode);
    return accountId;
  }
}
