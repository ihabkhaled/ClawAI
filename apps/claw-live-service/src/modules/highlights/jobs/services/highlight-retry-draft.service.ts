import { Inject, Injectable, Optional } from '@nestjs/common';
import {
  HighlightErrorCode,
  type HighlightPublishSettings,
  type HighlightRetryDraftResponse,
  HighlightSourceKind,
  type HighlightUploadView,
} from '@claw/shared-types';

import { HighlightYoutubeAccountStatus } from '../../../../generated/prisma';
import { HIGHLIGHT_RETRYABLE_JOB_STATUSES } from '../../contracts/constants/highlight-retry.constants';
import { HIGHLIGHT_UPLOAD_PORT } from '../../contracts/constants/highlight-tokens.constants';
import { HighlightError } from '../../contracts/errors/highlight.error';
import type { HighlightUploadPort } from '../../contracts/ports/highlight-upload.port';
import { HighlightAccessService } from '../../shared/services/highlight-access.service';
import { HighlightJobRepository } from '../repositories/highlight-job.repository';
import type { HighlightJobDetailRow } from '../types/highlight-job-records.types';
import { highlightPlanAllowsCreate } from '../utilities/highlight-admission.utility';
import {
  safeHighlightLink,
  toHighlightJobSettings,
  toHighlightPublishSettings,
} from '../utilities/highlight-job-view.utility';

/**
 * `GET /highlights/jobs/:id/retry-draft` (ADR-270): what the owner chose for an unsuccessful job, so
 * the wizard can be filled again. It only reads: the user then checks the source again, sees a new
 * price and confirms through the create route. Nothing is charged here.
 */
@Injectable()
export class HighlightRetryDraftService {
  constructor(
    private readonly access: HighlightAccessService,
    private readonly jobs: HighlightJobRepository,
    @Optional()
    @Inject(HIGHLIGHT_UPLOAD_PORT)
    private readonly uploads?: HighlightUploadPort,
  ) {}

  /** A foreign id is a 404 before anything else; the gate is the one of creating a job. */
  async draft(userId: string, jobId: string): Promise<HighlightRetryDraftResponse> {
    const job = await this.jobs.findOwned(userId, jobId);
    if (job === null) throw new HighlightError(HighlightErrorCode.HIGHLIGHT_NOT_FOUND);
    const caller = await this.access.requireNewWork(userId);
    if (!highlightPlanAllowsCreate(caller)) {
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_PLAN_NOT_ALLOWED);
    }
    if (!HIGHLIGHT_RETRYABLE_JOB_STATUSES.includes(job.status)) {
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_INVALID_STATE);
    }
    const isUpload = String(job.sourceKind) === String(HighlightSourceKind.UPLOAD);
    const keptFiles = isUpload && caller.policy.config.fileSourceEnabled !== false;
    return {
      sourceKind: isUpload ? HighlightSourceKind.UPLOAD : HighlightSourceKind.LINK,
      // The watch address only: the pasted source address never leaves the server.
      link: isUpload ? null : safeHighlightLink(job.watchUrl),
      upload: keptFiles ? await this.keptUpload(userId, jobId) : null,
      settings: toHighlightJobSettings(job),
      // The user's own picks, never a model that replaced one.
      models: job.models.map(({ provider, model }) => ({ provider, model })),
      publish: job.autoUpload ? await this.publishOf(userId, job) : null,
    };
  }

  private async keptUpload(userId: string, jobId: string): Promise<HighlightUploadView | null> {
    return (await this.uploads?.keptViewForJob(userId, jobId)) ?? null;
  }

  /** A channel that was disconnected since is not offered again. */
  private async publishOf(
    userId: string,
    job: HighlightJobDetailRow,
  ): Promise<HighlightPublishSettings> {
    const publish = toHighlightPublishSettings(job);
    const status =
      job.youtubeAccountId === null
        ? null
        : await this.jobs.ownedYoutubeAccountStatus(userId, job.youtubeAccountId);
    const connected = status !== null && status !== HighlightYoutubeAccountStatus.REVOKED;
    return { ...publish, youtubeAccountId: connected ? job.youtubeAccountId : null };
  }
}
