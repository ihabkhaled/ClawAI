import { randomUUID } from 'node:crypto';

import { HttpStatus, Injectable, Optional } from '@nestjs/common';
import { CachedSettingsReader } from '@claw/shared-settings';

import { ResearchWorkflowKind } from '../../../common/enums/research-workflow-kind.enum';
import { BusinessException } from '../../../common/errors/business.exception';
import { EntityNotFoundException } from '../../../common/errors/entity-not-found.exception';
import { ResearchRunRepository } from '../../research/repositories/research-run.repository';
import { ResearchEvidenceStoreService } from '../../research/services/research-evidence-store.service';
import {
  DEEP_NOT_DELETABLE_CODE,
  DEEP_NOT_DELETABLE_MESSAGE_KEY,
} from '../constants/deep-admission.constants';
import {
  DEEP_DISCLOSURE_WITHDRAW_LATE_CODE,
  DEEP_DISCLOSURE_WITHDRAW_LATE_MESSAGE_KEY,
} from '../constants/deep-disclosure.constants';
import {
  DEEP_JOB_NOT_READY_CODE,
  DEEP_JOB_NOT_READY_MESSAGE_KEY,
} from '../constants/deep-research.constants';
import { DeepJobStopReason } from '../enums/deep-job-stop-reason.enum';
import { DeepJobEndManager } from '../managers/deep-job-end.manager';
import { DeepJobFinalizeManager } from '../managers/deep-job-finalize.manager';
import { DeepJobPauseManager } from '../managers/deep-job-pause.manager';
import { ResearchJobEvidenceRepository } from '../repositories/research-job-evidence.repository';
import { ResearchJobListRepository } from '../repositories/research-job-list.repository';
import { ResearchJobSourceViewRepository } from '../repositories/research-job-source-view.repository';
import { ResearchJobRepository } from '../repositories/research-job.repository';
import { deepJobBoundsOf } from '../utilities/deep-job-bounds.utility';
import { readDeepDiscoveryTunables } from '../utilities/deep-discovery-tunables.utility';
import { readDeepJobRunLimits } from '../utilities/deep-job-run-limits.utility';
import { toSourceView } from '../utilities/deep-job-source-view.utility';
import type { ListDeepJobsDto } from '../dto/deep-job-list.dto';
import { DeepDisclosureService } from './deep-disclosure.service';
import { DeepJobMoneyService } from './deep-job-money.service';
import { DeepWorkerLimitsService } from './deep-worker-limits.service';
import { DEFAULT_DEEP_WORKER_LIMITS } from '../utilities/deep-worker-limits.utility';
import { storedBundleOf } from '../utilities/deep-job-stored-bundle.utility';
import { storedReportOf } from '../utilities/deep-job-stored-report.utility';
import { FINISHED_JOB_STATUSES } from '../utilities/deep-job-queries.utility';
import { hasAcceptedLimit } from '../utilities/deep-job-pause.utility';
import { ownerPauseViewOf, readDeepOwnerPauseRules } from '../utilities/deep-owner-pause.utility';
import { wordCountOf } from '../utilities/deep-evidence.utility';
import { fallbackReportOf, needsFallbackReport } from '../utilities/deep-fallback-report.utility';
import { readDeepPlannerLimits } from '../utilities/deep-planner-limits.utility';
import { isActiveStatus, queuePositionOf, toJobView } from '../utilities/deep-job-view.utility';
import { type ResearchJob, ResearchJobStatus } from '../../../generated/prisma';
import type {
  DeepJobDetail,
  DeepJobListResult,
  DeepJobReportView,
  DeepJobView,
} from '../types/deep-research.types';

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
    private readonly ends: DeepJobEndManager,
    @Optional() private readonly workerLimits?: DeepWorkerLimitsService,
    @Optional() private readonly reader?: CachedSettingsReader,
    // Absent: an ended job without a report shows none, only its sources.
    @Optional() private readonly fallbackSources?: ResearchJobEvidenceRepository,
    @Optional() private readonly money?: DeepJobMoneyService,
    @Optional() private readonly pauses?: DeepJobPauseManager,
    @Optional() private readonly disclosure?: DeepDisclosureService,
  ) {}

  /**
   * Takes back the consent of one of the owner's jobs. A job still researching then ends before it sends anything
   * more. Once the report is being written, or the job is over, there is nothing left to stop.
   */
  async withdrawConsent(userId: string, id: string): Promise<DeepJobDetail> {
    const job = await this.owned(userId, id);
    if (job.status === ResearchJobStatus.WRITING || !isActiveStatus(job.status)) {
      throw new BusinessException(
        DEEP_DISCLOSURE_WITHDRAW_LATE_MESSAGE_KEY,
        DEEP_DISCLOSURE_WITHDRAW_LATE_CODE,
        HttpStatus.CONFLICT,
      );
    }
    await this.disclosure?.withdraw(job, new Date());
    return this.get(userId, id);
  }

  private async consentActiveOf(job: ResearchJob): Promise<boolean> {
    return job.status === ResearchJobStatus.WRITING || !isActiveStatus(job.status)
      ? false
      : ((await this.disclosure?.hasActiveConsent(job)) ?? false);
  }

  /** One page of the owner's jobs: filtered, searched and sorted by the database. */
  async listPage(userId: string, query: ListDeepJobsDto): Promise<DeepJobListResult> {
    const now = new Date();
    const tunables = readDeepDiscoveryTunables(this.reader);
    const { rows, total } = await this.lists.listPage(userId, query);
    const queued = rows.some((job) => job.status === ResearchJobStatus.QUEUED)
      ? await this.jobs.queuedOrder()
      : [];
    return {
      data: rows.map((job) => toJobView(job, now, queuePositionOf(queued, job.id), tunables)),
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
    const [rows, queued] = await Promise.all([
      this.jobs.listOwned(userId, readDeepJobRunLimits(this.reader).jobListLimit),
      this.jobs.queuedOrder(),
    ]);
    const tunables = readDeepDiscoveryTunables(this.reader);
    return rows.map((job) => toJobView(job, now, queuePositionOf(queued, job.id), tunables));
  }

  /** Whether this person still has a job of their own to open. */
  hasHistory(userId: string): Promise<boolean> {
    return this.jobs.hasOwned(userId);
  }

  async get(userId: string, id: string): Promise<DeepJobDetail> {
    const job = await this.owned(userId, id);
    const run = isActiveStatus(job.status) ? null : await this.runs.findById(job.runId, userId);
    const sources = await this.sourceViews.forDetail(
      job.id,
      readDeepJobRunLimits(this.reader).sourcesShownLimit,
    );
    const now = new Date();
    const position =
      job.status === ResearchJobStatus.QUEUED
        ? queuePositionOf(await this.jobs.queuedOrder(), id)
        : null;
    const money = await this.money?.viewOf(job);
    const tunables = readDeepDiscoveryTunables(this.reader);
    const view = toJobView(job, now, position, tunables);
    return {
      ...view,
      // The pause asks for money, so it says how much can be added now.
      ...(view.pause === undefined || view.pause === null
        ? {}
        : { pause: { ...view.pause, topUp: money?.topUp ?? null } }),
      ...(money === undefined ? {} : { money }),
      consentActive: await this.consentActiveOf(job),
      ...ownerPauseViewOf(
        job,
        readDeepOwnerPauseRules(this.reader),
        now.getTime(),
        deepJobBoundsOf(job, tunables),
      ),
      bundle: storedBundleOf(run?.bundle),
      report: storedReportOf(job.report, job.finishedAt, now),
      ...(await this.reportOf(job)),
      sources: sources.map(toSourceView),
    };
  }

  /** The stored report; for an ended job with sources and none, the source-list report built from its rows. */
  private async reportOf(job: ResearchJob): Promise<DeepJobReportView> {
    const fallback =
      needsFallbackReport(job) && this.fallbackSources !== undefined
        ? fallbackReportOf(
            job,
            await this.fallbackSources.sourcesForEvidence(job.id),
            readDeepPlannerLimits(this.reader).evidenceMaxSources,
          )
        : null;
    return fallback === null
      ? { reportMarkdown: job.reportMarkdown, reportWordCount: job.reportWordCount }
      : { reportMarkdown: fallback, reportWordCount: wordCountOf(fallback) };
  }

  /**
   * Asks the job to stop. A job no worker holds (queued or waiting) ends at once;
   * a running one stops before its next search and keeps what it found.
   */
  async cancel(userId: string, id: string): Promise<DeepJobDetail> {
    const job = await this.owned(userId, id);
    if (job.status === ResearchJobStatus.WRITING) {
      // No worker holds a WRITING job (its report is being written elsewhere): it ends here, and counts
      // like any job cancelled after its first search.
      if (
        await this.jobs.cancelWriting(id, userId, DeepJobStopReason.CANCELLED_BY_USER, new Date())
      ) {
        await this.ends.ended(id);
      } else {
        // The report arrived first (nothing is changed) or only a newer image may end this job: the wish is kept for it.
        await this.jobs.requestCancel(id, userId);
      }
      return this.get(userId, id);
    }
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
    } else {
      await this.cancelPaused(userId, id);
    }
    return this.get(userId, id);
  }

  /**
   * A job waiting for a decision has no worker either. The wish is already on the row, so a pause that changes hands
   * right now is still cancelled by the next sweep; one that just went to its report ends here.
   */
  private async cancelPaused(userId: string, id: string): Promise<void> {
    const job = await this.jobs.findById(id);
    if (job === null || !hasAcceptedLimit(job)) {
      return;
    }
    if (job.status !== ResearchJobStatus.WRITING) {
      await this.pauses?.cancel(job);
      return;
    }
    if (
      await this.jobs.cancelWriting(id, userId, DeepJobStopReason.CANCELLED_BY_USER, new Date())
    ) {
      await this.ends.ended(id);
    }
  }

  /**
   * The owner removes a FINISHED job: its texts are wiped, its counters stay (they feed the daily start
   * limit). A job that is not over is a 409; another user's, or an unknown, or an already deleted one is a 404.
   */
  async remove(userId: string, id: string): Promise<void> {
    const job = await this.owned(userId, id);
    if (!FINISHED_JOB_STATUSES.includes(job.status)) {
      throw new BusinessException(
        DEEP_NOT_DELETABLE_MESSAGE_KEY,
        DEEP_NOT_DELETABLE_CODE,
        HttpStatus.CONFLICT,
      );
    }
    if (!(await this.jobs.softDelete(id, userId, new Date()))) {
      throw new EntityNotFoundException('ResearchJob', id);
    }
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
