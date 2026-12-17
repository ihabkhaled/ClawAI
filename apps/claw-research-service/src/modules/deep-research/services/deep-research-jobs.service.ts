import { randomUUID } from 'node:crypto';

import { HttpStatus, Injectable, Optional } from '@nestjs/common';

import { ResearchWorkflowKind } from '../../../common/enums/research-workflow-kind.enum';
import { BusinessException } from '../../../common/errors/business.exception';
import { EntityNotFoundException } from '../../../common/errors/entity-not-found.exception';
import { ResearchRunRepository } from '../../research/repositories/research-run.repository';
import { ResearchEvidenceStoreService } from '../../research/services/research-evidence-store.service';
import {
  DEEP_JOB_LIST_LIMIT,
  DEEP_JOB_NOT_READY_CODE,
  DEEP_JOB_NOT_READY_MESSAGE_KEY,
} from '../constants/deep-research.constants';
import { DeepJobStopReason } from '../enums/deep-job-stop-reason.enum';
import { DeepJobFinalizeManager } from '../managers/deep-job-finalize.manager';
import { ResearchJobListRepository } from '../repositories/research-job-list.repository';
import { ResearchJobSourceViewRepository } from '../repositories/research-job-source-view.repository';
import { ResearchJobRepository } from '../repositories/research-job.repository';
import { toSourceView } from '../utilities/deep-job-source-view.utility';
import type { ListDeepJobsDto } from '../dto/deep-job-list.dto';
import { DeepWorkerLimitsService } from './deep-worker-limits.service';
import { DEFAULT_DEEP_WORKER_LIMITS } from '../utilities/deep-worker-limits.utility';
import { storedBundleOf } from '../utilities/deep-job-stored-bundle.utility';
import { storedReportOf } from '../utilities/deep-job-stored-report.utility';
import { isActiveStatus, toJobView } from '../utilities/deep-job-view.utility';
import type { ResearchJob } from '../../../generated/prisma';
import type { DeepJobDetail, DeepJobListResult, DeepJobView } from '../types/deep-research.types';

/** An owner's jobs: list, read, cancel and use the result in a chat. Another user's job is a 404. */
@Injectable()
export class DeepResearchJobsService {
  constructor(
    private readonly jobs: ResearchJobRepository,
    private readonly lists: ResearchJobListRepository,
    private readonly sourceViews: ResearchJobSourceViewRepository,
    private readonly runs: ResearchRunRepository,
    private readonly finalizer: DeepJobFinalizeManager,
    private readonly evidence: ResearchEvidenceStoreService,
    @Optional() private readonly workerLimits?: DeepWorkerLimitsService,
  ) {}

  /** One page of the owner's jobs: filtered, searched and sorted by the database. */
  async listPage(userId: string, query: ListDeepJobsDto): Promise<DeepJobListResult> {
    const now = new Date();
    const { rows, total } = await this.lists.listPage(userId, query);
    return {
      data: rows.map((job) => toJobView(job, now)),
      meta: {
        total,
        page: query.page,
        limit: query.limit,
        totalPages: Math.max(1, Math.ceil(total / query.limit)),
      },
    };
  }

  /** The older answer (the newest few, no paging) for a client that sends no list options. */
  async list(userId: string): Promise<DeepJobView[]> {
    const now = new Date();
    const rows = await this.jobs.listOwned(userId, DEEP_JOB_LIST_LIMIT);
    return rows.map((job) => toJobView(job, now));
  }

  async get(userId: string, id: string): Promise<DeepJobDetail> {
    const job = await this.owned(userId, id);
    const run = isActiveStatus(job.status) ? null : await this.runs.findById(job.runId, userId);
    const sources = await this.sourceViews.forDetail(job.id);
    const now = new Date();
    return {
      ...toJobView(job, now),
      bundle: storedBundleOf(run?.bundle),
      report: storedReportOf(job.report, job.finishedAt, now),
      reportMarkdown: job.reportMarkdown,
      reportWordCount: job.reportWordCount,
      sources: sources.map(toSourceView),
    };
  }

  /**
   * Asks the job to stop. A job no worker holds (queued or waiting) ends at once;
   * a running one stops before its next search and keeps what it found.
   */
  async cancel(userId: string, id: string): Promise<DeepJobDetail> {
    await this.owned(userId, id);
    await this.jobs.requestCancel(id, userId);
    const leaseToken = randomUUID();
    const now = new Date();
    const free = await this.jobs.claimById(
      id,
      leaseToken,
      now,
      new Date(
        now.getTime() + (this.workerLimits?.current() ?? DEFAULT_DEEP_WORKER_LIMITS).leaseMs,
      ),
    );
    if (free !== null) {
      await this.finalizer.finalize(free, leaseToken, DeepJobStopReason.CANCELLED_BY_USER);
    }
    return this.get(userId, id);
  }

  /**
   * Puts the finished job's sources into one chat's research memory, so the next
   * research turn there reads them through the usual fenced evidence. The rows are
   * scoped to this user, so naming a chat that is not theirs reaches nobody.
   */
  async attachToChat(userId: string, id: string, threadId: string): Promise<DeepJobDetail> {
    const detail = await this.get(userId, id);
    if (detail.bundle === null) {
      throw new BusinessException(
        DEEP_JOB_NOT_READY_MESSAGE_KEY,
        DEEP_JOB_NOT_READY_CODE,
        HttpStatus.CONFLICT,
      );
    }
    if ((await this.jobs.countAttached(detail.runId, userId, threadId)) === 0) {
      await this.evidence.persist({
        runId: detail.runId,
        userId,
        threadId,
        round: 1,
        workflow: ResearchWorkflowKind.SEARCH_THEN_FETCH,
        items: detail.bundle.items,
        directKeys: new Set(),
        now: new Date(),
        ...(detail.bundle.validation === undefined ? {} : { validation: detail.bundle.validation }),
      });
    }
    await this.jobs.setThread(id, userId, threadId);
    return { ...detail, threadId };
  }

  private async owned(userId: string, id: string): Promise<ResearchJob> {
    const job = await this.jobs.findOwned(id, userId);
    // A removed job is gone for its owner too (the repository skips it): no read, no cancel, no chat.
    if (job === null) {
      throw new EntityNotFoundException('ResearchJob', id);
    }
    return job;
  }
}
