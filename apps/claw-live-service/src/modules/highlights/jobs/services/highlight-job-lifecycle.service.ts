import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import {
  HighlightErrorCode,
  type HighlightJobDetail,
  HighlightJobStatus as HighlightWireJobStatus,
} from '@claw/shared-types';

import { HighlightJobStatus } from '../../../../generated/prisma';
import {
  HIGHLIGHT_PUBLICATION_PORT,
  HIGHLIGHT_TIKTOK_PORT,
  HIGHLIGHT_TOKEN_METER_PORT,
  HIGHLIGHT_UPLOAD_PORT,
} from '../../contracts/constants/highlight-tokens.constants';
import { HighlightError } from '../../contracts/errors/highlight.error';
import type { PublicationPort } from '../../contracts/ports/highlight-publication.port';
import type { HighlightTiktokPort } from '../../contracts/ports/highlight-tiktok.port';
import type { HighlightTokenMeterPort } from '../../contracts/ports/highlight-token-meter.port';
import type { HighlightUploadPort } from '../../contracts/ports/highlight-upload.port';
import { highlightTokenGateError } from '../../contracts/utilities/highlight-token-room.utility';
import { HighlightJobRepository } from '../repositories/highlight-job.repository';
import type { HighlightJobDetailRow } from '../types/highlight-job-records.types';
import type {
  HighlightAttestCommand,
  HighlightResumeBody,
} from '../types/highlight-job-requests.types';
import { highlightRightsVersionError } from '../utilities/highlight-publish.utility';
import { highlightResumeError } from '../utilities/highlight-resume.utility';
import { HighlightAccessService } from '../../shared/services/highlight-access.service';
import { HighlightJobViewService } from './highlight-job-view.service';
import { HighlightLiveUpdatesService } from './highlight-live-updates.service';
import { HighlightRightsService } from './highlight-rights.service';

/**
 * Cancel, resume, attest and delete. Cancel and delete always work (also with the feature off or
 * no access); resume and a later attestation are new work and need the feature-access rule. The engine does the actual
 * stopping and removing: these routes only record the request.
 */
@Injectable()
export class HighlightJobLifecycleService {
  private readonly logger = new Logger(HighlightJobLifecycleService.name);

  constructor(
    private readonly access: HighlightAccessService,
    private readonly jobs: HighlightJobRepository,
    private readonly views: HighlightJobViewService,
    private readonly rights: HighlightRightsService,
    private readonly updates: HighlightLiveUpdatesService,
    @Optional()
    @Inject(HIGHLIGHT_PUBLICATION_PORT)
    private readonly publications?: PublicationPort,
    @Optional()
    @Inject(HIGHLIGHT_TOKEN_METER_PORT)
    private readonly tokens?: HighlightTokenMeterPort,
    @Optional()
    @Inject(HIGHLIGHT_UPLOAD_PORT)
    private readonly uploads?: HighlightUploadPort,
    @Optional()
    @Inject(HIGHLIGHT_TIKTOK_PORT)
    private readonly tiktok?: HighlightTiktokPort,
  ) {}

  /**
   * Also stops the job's pending uploads: a clip that was ready before the cancel may be waiting to
   * go to YouTube. A repeat of a cancel answers with the job (and, while it is still stopping,
   * stops the uploads again); a finished job cannot be cancelled.
   */
  async cancel(userId: string, jobId: string): Promise<HighlightJobDetail> {
    const job = await this.owned(userId, jobId);
    if (await this.jobs.requestCancel(userId, jobId, new Date())) {
      await this.cancelUploads(jobId);
      return this.announced(userId, jobId);
    }
    const stopping =
      job.status === HighlightJobStatus.CANCELLING || job.status === HighlightJobStatus.CANCELLED;
    const current = await this.owned(userId, jobId);
    if (current.status === HighlightJobStatus.CANCELLING) await this.cancelUploads(jobId);
    if (stopping || current.status === HighlightJobStatus.CANCELLING) {
      return this.views.detail(userId, jobId);
    }
    throw new HighlightError(HighlightErrorCode.HIGHLIGHT_INVALID_STATE);
  }

  async resume(
    userId: string,
    jobId: string,
    body: HighlightResumeBody,
  ): Promise<HighlightJobDetail> {
    const job = await this.owned(userId, jobId);
    const caller = await this.access.requireNewWork(userId);
    const errorCode = highlightResumeError({
      job,
      body,
      maxApprovedMaxMicroUsd: caller.policy.config.maxApprovedMaxMicroUsd,
      now: new Date(),
      tokenGateError: highlightTokenGateError(caller),
    });
    if (errorCode !== null) throw new HighlightError(errorCode);
    const resumed = await this.jobs.resume({
      userId,
      jobId,
      approvedMaxMicroUsd: BigInt(body.approvedMaxMicroUsd),
      hasStarted: job.startedAt !== null,
    });
    if (!resumed) throw new HighlightError(HighlightErrorCode.HIGHLIGHT_INVALID_STATE);
    return this.announced(userId, jobId);
  }

  async attestRights(command: HighlightAttestCommand): Promise<HighlightJobDetail> {
    const job = await this.owned(command.userId, command.jobId);
    await this.access.requireNewWork(command.userId);
    if (!command.body.accepted) {
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_RIGHTS_REQUIRED);
    }
    const stale = highlightRightsVersionError(command.body);
    if (stale !== null) throw new HighlightError(stale);
    await this.rights.recordOnce(
      command.userId,
      command.jobId,
      this.rights.attestation(job.sourceIdentity, command.acceptLanguage),
    );
    return this.views.detail(command.userId, command.jobId);
  }

  /**
   * Idempotent: a job already being deleted, or already gone, answers the same way; anybody else's
   * id is a 404. YouTube videos already published stay on YouTube.
   */
  async remove(userId: string, jobId: string): Promise<void> {
    const found = await this.jobs.findOwnedStatus(userId, jobId);
    if (found === null) {
      if (await this.jobs.hasOwnedTombstone(userId, jobId)) return;
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_NOT_FOUND);
    }
    if (found.status === HighlightJobStatus.DELETING) return;
    await this.cancelUploads(jobId);
    await this.releaseTokenHolds(jobId);
    await this.jobs.markDeleting(userId, jobId, new Date());
    await this.removeUpload(jobId);
    await this.updates.jobStatus(jobId, {
      status: HighlightWireJobStatus.DELETING,
      progressPercent: 0,
      pauseReason: null,
      failureCode: null,
    });
  }

  private async owned(userId: string, jobId: string): Promise<HighlightJobDetailRow> {
    const job = await this.jobs.findOwned(userId, jobId);
    if (job === null) throw new HighlightError(HighlightErrorCode.HIGHLIGHT_NOT_FOUND);
    return job;
  }

  private async announced(userId: string, jobId: string): Promise<HighlightJobDetail> {
    const detail = await this.views.detail(userId, jobId);
    await this.updates.jobStatus(jobId, {
      status: detail.status,
      progressPercent: detail.progressPercent,
      pauseReason: detail.pauseReason,
      failureCode: detail.failureCode,
    });
    return detail;
  }

  /**
   * Gives the job's open holds of the daily token allowance back (ADR-257). Best effort: the sweep
   * closes anything this misses, as it does for a job that is gone.
   */
  private async releaseTokenHolds(jobId: string): Promise<void> {
    try {
      await this.tokens?.releaseForJob(jobId);
    } catch {
      this.logger.warn(`token holds of job ${jobId} could not be given back`);
    }
  }

  /**
   * The uploaded file goes at once: the worker that purges the job cannot delete uploads. Best
   * effort: the upload sweeper releases the file of a deleted job as well.
   */
  private async removeUpload(jobId: string): Promise<void> {
    try {
      const uploadId = await this.uploads?.uploadOfJob(jobId);
      if (typeof uploadId === 'string') await this.uploads?.remove(uploadId);
    } catch {
      this.logger.warn(`the uploaded file of job ${jobId} could not be removed yet`);
    }
  }

  /**
   * Best effort: a failure never blocks the cancel or the delete. A delete is stopped again by the
   * purge (and deleting the rows removes the uploads); a cancel can be repeated while it runs.
   */
  private async cancelUploads(jobId: string): Promise<void> {
    try {
      await this.publications?.cancelForJob(jobId);
    } catch {
      this.logger.warn(`uploads of job ${jobId} could not be stopped`);
    }
    // Apart from YouTube, so one failing never skips the other.
    try {
      await this.tiktok?.cancelForJob(jobId);
    } catch {
      this.logger.warn(`TikTok posts of job ${jobId} could not be stopped`);
    }
  }
}
