import { Injectable, Logger, Optional } from '@nestjs/common';

import { ResearchWorkflowKind } from '../../../common/enums/research-workflow-kind.enum';
import { describeErrorForLog } from '../../../common/utilities/describe-fetch-failure.utility';
import { type ResearchJob, ResearchJobStatus } from '../../../generated/prisma';
import { ResearchEvidenceStoreService } from '../../research/services/research-evidence-store.service';
import { ResearchMetricsService } from '../../metrics/services/research-metrics.service';
import { DEEP_JOB_CANCEL_REASONS } from '../constants/deep-research.constants';
import { outcomeOf } from '../utilities/deep-job-outcome.utility';
import { ResearchJobRepository } from '../repositories/research-job.repository';
import { ResearchJobSourceRepository } from '../repositories/research-job-source.repository';
import { DeepJobNoticeService } from '../services/deep-job-notice.service';
import { DeepJobEndManager } from './deep-job-end.manager';
import { buildJobBundle, stopTextOf } from '../utilities/deep-job-bundle.utility';
import { coverageOf, endStatusOf } from '../utilities/deep-job-coverage.utility';
import type { EvidenceBundle } from '../../research/types/evidence-bundle.types';
import type { DeepJobStopReason } from '../enums/deep-job-stop-reason.enum';
import { DeepJobHandoverManager } from './deep-job-handover.manager';

/**
 * Ends a job: builds its evidence bundle, writes it onto the job's research run
 * (the shape every consumer of research already reads), stores its sources,
 * hands a completed job to the report writer (or ends it) and tells the owner it ended. What
 * was found before a cancel or a limit is kept.
 */
@Injectable()
export class DeepJobFinalizeManager {
  private readonly logger = new Logger(DeepJobFinalizeManager.name);

  constructor(
    private readonly jobs: ResearchJobRepository,
    private readonly sources: ResearchJobSourceRepository,
    private readonly evidence: ResearchEvidenceStoreService,
    private readonly handover: DeepJobHandoverManager,
    private readonly notices: DeepJobNoticeService,
    @Optional() private readonly ends?: DeepJobEndManager,
    @Optional() private readonly metrics?: ResearchMetricsService,
  ) {}

  async finalize(
    job: ResearchJob,
    leaseToken: string,
    reason: DeepJobStopReason,
  ): Promise<boolean> {
    const bundle = await this.bundleOf(job, reason);
    const status = this.statusOf(job, reason, bundle);
    const now = new Date();
    // A job that ends partial (it stopped early, or some pages failed) still has sources and notes worth a report.
    const wroteSomething =
      status === ResearchJobStatus.COMPLETED || status === ResearchJobStatus.COMPLETED_PARTIAL;
    if (bundle !== null && wroteSomething && this.handover.enabled()) {
      return this.handOver(job, leaseToken, reason, bundle, now);
    }
    const written = await this.jobs.finalize({
      job,
      leaseToken,
      status,
      stopReason: reason,
      bundle,
      errorMessage: bundle === null ? `No sources: ${stopTextOf(reason)}.` : null,
      now,
    });
    if (!written) {
      return false;
    }
    if (bundle !== null) {
      this.storeSources(job, bundle, now);
    }
    this.notices.notifyInBackground(job, status, reason);
    // The row is saved: the finished event goes out and the count and price are settled (one function).
    await this.ends?.ended(job.id);
    this.metrics?.recordDeepJob(outcomeOf(status));
    this.logger.log(
      `research.deep finished job=${job.id} status=${status} reason=${reason} ` +
        `queries=${String(job.queriesUsed)} pagesRead=${String(job.pagesRead)} ` +
        `sources=${String(job.sourcesFound)} items=${String(bundle?.items.length ?? 0)} ` +
        `searchCalls=${String(job.searchCalls)} pageFetches=${String(job.pageFetches)} ` +
        `costMicroUsd=${String(job.costMicroUsd)}`,
    );
    return true;
  }

  /**
   * The job is done searching and noting: it goes to WRITING, its sources are numbered and chat-service is told AFTER
   * the save. The owner is told when the report is in (or the window ends), not now.
   */
  private async handOver(
    job: ResearchJob,
    leaseToken: string,
    reason: DeepJobStopReason,
    bundle: EvidenceBundle,
    now: Date,
  ): Promise<boolean> {
    if (!(await this.handover.handOver(job, leaseToken, reason, bundle))) {
      return false;
    }
    this.storeSources(job, bundle, now);
    await this.handover.publish(job.id);
    this.logger.log(
      `research.deep handed over job=${job.id} reason=${reason} pagesRead=${String(job.pagesRead)} ` +
        `sources=${String(job.sourcesFound)} notes=${String(job.notesWritten)}`,
    );
    return true;
  }

  /** A bundle that cannot be built never leaves a job open: it ends without one. */
  private async bundleOf(
    job: ResearchJob,
    reason: DeepJobStopReason,
  ): Promise<EvidenceBundle | null> {
    try {
      return buildJobBundle(job, await this.sources.forBundle(job.id), reason);
    } catch (error) {
      this.logger.error(`research.deep bundle failed job=${job.id}: ${describeErrorForLog(error)}`);
      return null;
    }
  }

  private statusOf(
    job: ResearchJob,
    reason: DeepJobStopReason,
    bundle: EvidenceBundle | null,
  ): ResearchJobStatus {
    return DEEP_JOB_CANCEL_REASONS.has(reason)
      ? ResearchJobStatus.CANCELLED
      : endStatusOf(reason, bundle !== null, coverageOf(job));
  }

  /** The evidence store rows: citation checks and thread memory read them like any run's. */
  private storeSources(job: ResearchJob, bundle: EvidenceBundle, now: Date): void {
    this.evidence.persistInBackground({
      runId: job.runId,
      userId: job.userId,
      threadId: job.threadId,
      round: 1,
      workflow: ResearchWorkflowKind.SEARCH_THEN_FETCH,
      items: bundle.items,
      directKeys: new Set(),
      now,
      ...(bundle.validation === undefined ? {} : { validation: bundle.validation }),
    });
  }
}
