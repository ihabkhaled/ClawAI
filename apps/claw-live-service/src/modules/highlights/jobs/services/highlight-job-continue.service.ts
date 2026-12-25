import { Injectable, Logger } from '@nestjs/common';
import { HighlightErrorCode, type HighlightJobDetail } from '@claw/shared-types';

import { HighlightError } from '../../contracts/errors/highlight.error';
import { HighlightAccessService } from '../../shared/services/highlight-access.service';
import { HighlightJobContinueRepository } from '../repositories/highlight-job-continue.repository';
import { HighlightJobRepository } from '../repositories/highlight-job.repository';
import { highlightTokenRoomError } from '../../contracts/utilities/highlight-token-room.utility';
import {
  highlightContinueLimitError,
  highlightPlanAllowsCreate,
  highlightUsageWindow,
} from '../utilities/highlight-admission.utility';
import { HighlightJobViewService } from './highlight-job-view.service';
import { HighlightLiveUpdatesService } from './highlight-live-updates.service';

/**
 * `POST /highlights/jobs/:id/continue` (ADR-270 amendment): the same FAILED job goes back to QUEUED
 * and the engine resumes it. Every finished unit, the downloaded source and every charge are kept;
 * nothing is charged here. The plan, job-count and token checks of creating a job apply; the
 * monthly money limit does not. The repository
 * decides whether the job may be continued, in one transaction.
 */
@Injectable()
export class HighlightJobContinueService {
  private readonly logger = new Logger(HighlightJobContinueService.name);

  constructor(
    private readonly access: HighlightAccessService,
    private readonly jobs: HighlightJobRepository,
    private readonly reopening: HighlightJobContinueRepository,
    private readonly views: HighlightJobViewService,
    private readonly updates: HighlightLiveUpdatesService,
  ) {}

  /** A foreign id is a 404 before anything else. */
  async continueJob(userId: string, jobId: string): Promise<HighlightJobDetail> {
    const job = await this.jobs.findOwned(userId, jobId);
    if (job === null) throw new HighlightError(HighlightErrorCode.HIGHLIGHT_NOT_FOUND);
    const caller = await this.access.requireNewWork(userId);
    if (!highlightPlanAllowsCreate(caller)) {
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_PLAN_NOT_ALLOWED);
    }
    // A job cannot start on an empty daily token window (ADR-257). The money limit is not asked: this
    // job was started, and only our own fault leaves a job that can be continued.
    const tokens = highlightTokenRoomError(caller);
    if (tokens !== null) throw new HighlightError(tokens);
    const refusal = await this.reopening.reopen({
      userId,
      jobId,
      window: highlightUsageWindow(new Date()),
      refuse: (usage, alreadyCounted) =>
        highlightContinueLimitError(caller.plan, usage, alreadyCounted),
    });
    if (refusal !== null) throw new HighlightError(refusal);
    // No title and no link: the id only.
    this.logger.log(`job continued jobId=${jobId}`);
    const detail = await this.views.detail(userId, jobId);
    await this.updates.jobStatus(jobId, {
      status: detail.status,
      progressPercent: detail.progressPercent,
      pauseReason: detail.pauseReason,
      failureCode: detail.failureCode,
    });
    return detail;
  }
}
