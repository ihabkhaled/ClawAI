import { randomUUID } from 'node:crypto';

import {
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from '@nestjs/common';

import { describeFetchFailure } from '../../../common/utilities/describe-fetch-failure.utility';
import { ResearchGovernanceSettingsService } from '../../governance/services/research-governance-settings.service';
import {
  DEEP_JOB_BACKOFF_BASE_MS,
  DEEP_JOB_CONCURRENCY_CEILING,
  DEEP_JOB_RETENTION_MS,
  DEEP_JOB_SWEEP_INTERVAL_MS,
  DEEP_JOB_TICK_MS,
} from '../constants/deep-research.constants';
import { DeepJobStep } from '../enums/deep-job-step.enum';
import { DeepJobStopReason } from '../enums/deep-job-stop-reason.enum';
import { ResearchJobRepository } from '../repositories/research-job.repository';
import { DeepResearchSettingsService } from '../services/deep-research-settings.service';
import { leaseUntilFor } from '../utilities/deep-job-limits.utility';
import { DeepJobFinalizeManager } from './deep-job-finalize.manager';
import { DeepJobSliceManager } from './deep-job-slice.manager';
import type { ResearchJob } from '../../../generated/prisma';

/**
 * Runs due jobs in this process. A job belongs to the worker holding its lease;
 * a worker that dies stops renewing it and another one resumes from the last
 * checkpoint. A clean shutdown gives its jobs back at once.
 */
@Injectable()
export class DeepJobWorkerManager implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(DeepJobWorkerManager.name);
  private readonly held = new Set<string>();
  private timers: NodeJS.Timeout[] = [];
  private claiming = false;
  private stopping = false;

  constructor(
    private readonly jobs: ResearchJobRepository,
    private readonly settings: DeepResearchSettingsService,
    private readonly governance: ResearchGovernanceSettingsService,
    private readonly slices: DeepJobSliceManager,
    private readonly finalizer: DeepJobFinalizeManager,
  ) {}

  onApplicationBootstrap(): void {
    const tick = setInterval(() => void this.tick(), DEEP_JOB_TICK_MS);
    const sweep = setInterval(() => void this.sweep(), DEEP_JOB_SWEEP_INTERVAL_MS);
    tick.unref();
    sweep.unref();
    this.timers = [tick, sweep];
  }

  async onModuleDestroy(): Promise<void> {
    this.stopping = true;
    for (const timer of this.timers) {
      clearInterval(timer);
    }
    if (this.held.size > 0) {
      await this.jobs.releaseTokens([...this.held]);
    }
  }

  /** Claims every due job the platform has a slot for and runs each without waiting. */
  async tick(): Promise<void> {
    if (this.claiming || this.stopping) {
      return;
    }
    this.claiming = true;
    try {
      while (this.held.size < DEEP_JOB_CONCURRENCY_CEILING) {
        const claimed = await this.claim();
        if (claimed === null) {
          break;
        }
        void this.drive(claimed.job, claimed.leaseToken);
      }
    } catch (error) {
      this.logger.warn(`research.deep claim failed: ${describeFetchFailure(error)}`);
    } finally {
      this.claiming = false;
    }
  }

  /** Claims one due job and runs it until it ends or has to wait. False when none was due. */
  async processNext(): Promise<boolean> {
    const claimed = await this.claim();
    if (claimed === null) {
      return false;
    }
    await this.drive(claimed.job, claimed.leaseToken);
    return true;
  }

  async sweep(): Promise<void> {
    try {
      const removed = await this.jobs.deleteFinishedBefore(
        new Date(Date.now() - DEEP_JOB_RETENTION_MS),
      );
      if (removed > 0) {
        this.logger.log(`research.deep swept jobs=${String(removed)}`);
      }
    } catch (error) {
      this.logger.warn(`research.deep sweep failed: ${describeFetchFailure(error)}`);
    }
  }

  private async claim(): Promise<{ job: ResearchJob; leaseToken: string } | null> {
    const { settings } = await this.settings.current();
    const leaseToken = randomUUID();
    const now = new Date();
    const job = await this.jobs.claimNext(
      leaseToken,
      now,
      leaseUntilFor(settings.searchIntervalMs, now),
      settings.maxConcurrentJobs,
    );
    if (job === null) {
      return null;
    }
    this.held.add(leaseToken);
    this.logger.log(
      `research.deep claimed job=${job.id} queries=${String(job.queriesUsed)} resumes=${String(job.resumeCount)}`,
    );
    return { job, leaseToken };
  }

  private async drive(job: ResearchJob, leaseToken: string): Promise<void> {
    try {
      await this.runSlices(job, leaseToken);
    } catch (error) {
      this.logger.error(`research.deep slice failed job=${job.id}: ${describeFetchFailure(error)}`);
      await this.giveBack(job.id, leaseToken, DEEP_JOB_BACKOFF_BASE_MS, true);
    } finally {
      this.held.delete(leaseToken);
    }
  }

  /** Every slice reads the settings again, so a switch-off or new price applies to a running job. */
  private async runSlices(first: ResearchJob, leaseToken: string): Promise<void> {
    let job = first;
    while (!this.stopping) {
      const [{ settings }, governance] = await Promise.all([
        this.settings.current(),
        this.governance.current(),
      ]);
      const result = await this.slices.run({
        job,
        leaseToken,
        settings,
        prices: governance.settings.unitCosts,
        startedAt: Date.now(),
      });
      if (result.step === DeepJobStep.LOST) {
        return;
      }
      if (result.step === DeepJobStep.STOP) {
        await this.finalizer.finalize(result.job, leaseToken, result.reason);
        return;
      }
      if (result.step === DeepJobStep.BACKOFF) {
        await this.giveBack(job.id, leaseToken, result.delayMs, false);
        return;
      }
      job = result.job;
    }
  }

  /** The release was refused: the owner asked to cancel while this worker held the job. */
  private async finishCancelled(jobId: string, leaseToken: string): Promise<void> {
    const job = await this.jobs.findById(jobId);
    if (job?.leaseToken === leaseToken && job.cancelRequested) {
      await this.finalizer.finalize(job, leaseToken, DeepJobStopReason.CANCELLED_BY_USER);
    }
  }

  private async giveBack(
    jobId: string,
    leaseToken: string,
    delayMs: number,
    failed: boolean,
  ): Promise<void> {
    try {
      const next = new Date(Date.now() + delayMs);
      if (!(await this.jobs.release(jobId, leaseToken, next, failed))) {
        await this.finishCancelled(jobId, leaseToken);
      }
    } catch (error) {
      // The lease runs out by itself and another worker resumes the job.
      this.logger.warn(`research.deep release failed job=${jobId}: ${describeFetchFailure(error)}`);
    }
  }
}
