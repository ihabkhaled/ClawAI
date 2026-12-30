import { Injectable, Logger, Optional } from '@nestjs/common';

import { describeErrorForLog } from '../../../common/utilities/describe-fetch-failure.utility';
import { MS_PER_MINUTE, MS_PER_SECOND } from '../constants/deep-planner.constants';
import { DeepJobStopReason } from '../enums/deep-job-stop-reason.enum';
import { ResearchJobEvidenceRepository } from '../repositories/research-job-evidence.repository';
import { ResearchJobRepository } from '../repositories/research-job.repository';
import { DeepJobEnder } from '../services/deep-job-ender';
import { DeepJobNoticeService } from '../services/deep-job-notice.service';
import { DeepJobSourcesReadyService } from '../services/deep-job-sources-ready.service';
import { DeepPlannerLimitsService } from '../services/deep-planner-limits.service';
import type { DeepHandoverLimits, DeepResearchPlanDocument } from '../types/deep-planner.types';
import { citationNumbersOf } from '../utilities/deep-evidence.utility';
import { documentFromDraft, planDocumentOf } from '../utilities/deep-plan-document.utility';
import { hasNewerPricePolicy, implementsPricePolicy } from '../utilities/deep-price-policy.utility';
import { codePlanOf } from '../utilities/deep-plan-vetting.utility';
import { type ResearchJob, ResearchJobStatus } from '../../../generated/prisma';
import type { EvidenceBundle } from '../../research/types/evidence-bundle.types';

/**
 * Hands a finished job to the report writer and takes care of the wait. When the notes are done the job goes to
 * WRITING with the report asked for, its citation numbers are fixed in code, and the sources-ready message goes out
 * AFTER the save. A message that did not go out is sent again by the sweep until it does. A job whose report does
 * not come in the window ends COMPLETED_PARTIAL with the organised source list and notes; a report that arrives
 * after that still replaces the source-list-only result once (the write-back service).
 */
@Injectable()
export class DeepJobHandoverManager {
  private readonly logger = new Logger(DeepJobHandoverManager.name);
  private lastSweepAt = 0;
  private sweeping = false;

  constructor(
    private readonly jobs: ResearchJobRepository,
    private readonly evidence: ResearchJobEvidenceRepository,
    private readonly ready: DeepJobSourcesReadyService,
    private readonly planner: DeepPlannerLimitsService,
    @Optional() private readonly ender?: DeepJobEnder,
    @Optional() private readonly notices?: DeepJobNoticeService,
  ) {}

  /** The switch: off, a finished job simply ends Completed with its sources and notes. */
  enabled(): boolean {
    return this.planner.current().handoverEnabled;
  }

  /**
   * Saves the hand-over: numbers the sources, sets WRITING and `reportRequestedAt`, closes the research run. False
   * (nothing changed) when the lease was lost. Call `publish` after it, once the caller's own work is saved.
   */
  async handOver(
    job: ResearchJob,
    leaseToken: string,
    reason: DeepJobStopReason,
    bundle: EvidenceBundle,
  ): Promise<boolean> {
    const limits = this.planner.current();
    // Re-read: the notes and the gap rounds changed the job's cost and plan after this slice began.
    const fresh = (await this.jobs.findById(job.id)) ?? job;
    const sources = await this.evidence.sourcesForEvidence(job.id);
    const now = new Date();
    const plan =
      planDocumentOf(fresh.researchPlan) ??
      documentFromDraft(codePlanOf(fresh, limits), {
        catalogSites: [],
        scheduled: 0,
        queries: [],
        reserve: [],
      });
    const document: DeepResearchPlanDocument = {
      ...plan,
      handover: {
        requestedAt: now.toISOString(),
        publishAttempts: 0,
        lastPublishAttemptAt: null,
        publishedAt: null,
      },
    };
    return this.evidence.handOver({
      job: fresh,
      leaseToken,
      stopReason: reason,
      bundle,
      document,
      numbers: citationNumbersOf(sources, limits.evidenceMaxSources),
      now,
    });
  }

  /** Sends the sources-ready message and records the attempt. True when the broker confirmed it. Never throws. */
  async publish(jobId: string): Promise<boolean> {
    try {
      const job = await this.jobs.findById(jobId);
      const plan = job === null ? null : planDocumentOf(job.researchPlan);
      if (
        job === null ||
        job.status !== ResearchJobStatus.WRITING ||
        !implementsPricePolicy(job.pricePolicyVersion)
      ) {
        return false;
      }
      const sent = await this.ready.publish(job);
      if (plan !== null && plan.handover !== null) {
        const now = new Date().toISOString();
        await this.evidence.savePlanDocument(job.id, {
          ...plan,
          handover: {
            // Keeps the writer's last sign of life.
            ...plan.handover,
            requestedAt: plan.handover?.requestedAt ?? now,
            publishAttempts: (plan.handover?.publishAttempts ?? 0) + 1,
            lastPublishAttemptAt: now,
            publishedAt: sent ? now : (plan.handover?.publishedAt ?? null),
          },
        });
      }
      return sent;
    } catch (error) {
      this.logger.warn(`research.deep publish failed job=${jobId}: ${describeErrorForLog(error)}`);
      return false;
    }
  }

  /**
   * The report writer says it is still working on this job. While it keeps saying so the window does not end the job,
   * and when it falls silent the message is sent again. False when the job does not wait for a report.
   */
  async writerProgress(jobId: string, userId: string, now: Date = new Date()): Promise<boolean> {
    const job = await this.jobs.findOwned(jobId, userId);
    if (job?.deletedAt !== null || job.status !== ResearchJobStatus.WRITING) {
      return false;
    }
    const plan = planDocumentOf(job.researchPlan);
    if (!plan?.handover) {
      return false;
    }
    await this.evidence.savePlanDocument(job.id, {
      ...plan,
      handover: { ...plan.handover, lastProgressAt: now.toISOString() },
    });
    return true;
  }

  /** The job ends partial with its source list and notes. True only for the caller that ended it. */
  async endWithoutReport(jobId: string): Promise<boolean> {
    const ended = await this.evidence.endWithoutReport(
      jobId,
      DeepJobStopReason.REPORT_NOT_WRITTEN,
      new Date(),
    );
    if (ended) {
      this.logger.log(`research.deep ended without a report job=${jobId}`);
      const job = await this.jobs.findById(jobId);
      if (job !== null) {
        this.notices?.notifyInBackground(job, job.status, DeepJobStopReason.REPORT_NOT_WRITTEN);
      }
      await this.ender?.ended(jobId);
    }
    return ended;
  }

  /**
   * One look at the jobs that wait for a report: a job past its window ends partial; a job whose message never went
   * out is sent again. Throttled, safe to call on every worker tick, never throws.
   */
  async sweep(now: Date = new Date()): Promise<void> {
    const limits = this.planner.current();
    if (this.sweeping || now.getTime() - this.lastSweepAt < limits.sweepSeconds * MS_PER_SECOND) {
      return;
    }
    this.sweeping = true;
    this.lastSweepAt = now.getTime();
    try {
      for (const job of await this.evidence.listWriting(limits.sweepBatch)) {
        await this.sweepOne(job, limits, now);
      }
    } catch (error) {
      this.logger.warn(`research.deep handover sweep failed: ${describeErrorForLog(error)}`);
    } finally {
      this.sweeping = false;
    }
  }

  /**
   * One waiting job. A writer that reported progress recently is alive: it is left alone past the window, up to the
   * longest window. One that was seen and fell silent (a restart or a release stopped it) is asked again, whatever
   * the number of sends so far, and keeps its sections. When the job does end, the writer is asked one last time, so
   * the chat still gets a report that replaces the source list. A job that pays for its report is asked BEFORE it ends
   * and never after (`lastCall`).
   */
  private async sweepOne(job: ResearchJob, limits: DeepHandoverLimits, now: Date): Promise<void> {
    const handover = planDocumentOf(job.researchPlan)?.handover ?? null;
    const waited = now.getTime() - (job.reportRequestedAt?.getTime() ?? 0);
    const lastSeen = handover?.lastProgressAt ? Date.parse(handover.lastProgressAt) : null;
    const silentFor = lastSeen === null ? null : now.getTime() - lastSeen;
    if (handover !== null && hasNewerPricePolicy(job.pricePolicyVersion)) {
      if (handover.lastCallAt) {
        // Not asked again: a report after this end is a gift the platform would pay for.
        const lastCallAge = now.getTime() - Date.parse(handover.lastCallAt);
        if (lastCallAge >= limits.retryMinutes * MS_PER_MINUTE) await this.endWithoutReport(job.id);
        return;
      }
      if (this.isOver(waited, silentFor, limits)) {
        await this.lastCall(job, now);
        return;
      }
    } else if (this.isOver(waited, silentFor, limits)) {
      await this.endAtWindow(job);
      return;
    }
    if (this.isResendDue(handover, silentFor, limits, now)) {
      await this.publish(job.id);
    }
  }

  /** Past the longest window, or past the window with a writer that is not coming back on its own. */
  private isOver(waited: number, silentFor: number | null, limits: DeepHandoverLimits): boolean {
    // Silent for every retry it would have had, or never seen at all.
    const gaveUp =
      silentFor === null || silentFor >= limits.retryMinutes * limits.publishMax * MS_PER_MINUTE;
    return (
      waited >= limits.maxWindowMinutes * MS_PER_MINUTE ||
      (waited >= limits.windowMinutes * MS_PER_MINUTE && gaveUp)
    );
  }

  /**
   * The message is sent again while the job still waits and the last send is older than the retry time: at most
   * `publishMax` sends for a writer never seen, and always for one that was seen and fell silent.
   */
  private isResendDue(
    handover: DeepResearchPlanDocument['handover'],
    silentFor: number | null,
    limits: DeepHandoverLimits,
    now: Date,
  ): boolean {
    const retryMs = limits.retryMinutes * MS_PER_MINUTE;
    const lastTry = handover?.lastPublishAttemptAt ? Date.parse(handover.lastPublishAttemptAt) : 0;
    const due =
      silentFor === null
        ? handover !== null && handover.publishAttempts < limits.publishMax
        : silentFor >= retryMs;
    return due && now.getTime() - lastTry >= retryMs;
  }

  /**
   * A job that pays for its report is not ended while finished sections may be waiting in the chat: ending refunds
   * everything, and the sections would still arrive. The mark is saved before the message goes out, so the writer that
   * reads it gets no new call granted and sends what it has while the job still waits.
   */
  private async lastCall(job: ResearchJob, now: Date): Promise<void> {
    const plan = planDocumentOf(job.researchPlan);
    if (!plan?.handover) return;
    await this.evidence.savePlanDocument(job.id, {
      ...plan,
      handover: { ...plan.handover, lastCallAt: now.toISOString() },
    });
    this.logger.log(`research.deep last call for the report job=${job.id}`);
    await this.publish(job.id);
  }

  private async endAtWindow(job: ResearchJob): Promise<void> {
    if (await this.endWithoutReport(job.id)) {
      // Best effort (publish never throws): the job has its source list either way.
      await this.ready.publish(job);
    }
  }
}
