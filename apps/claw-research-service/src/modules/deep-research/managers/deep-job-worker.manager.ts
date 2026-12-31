import { randomUUID } from 'node:crypto';

import {
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
  Optional,
} from '@nestjs/common';

import {
  RESEARCH_WORKER_ALIVE_KEY,
  RESEARCH_WORKER_ALIVE_REDIS_TIMEOUT_MS,
  RESEARCH_WORKER_ALIVE_TTL_SECONDS,
} from '../../../common/constants/research-worker.constants';
import { RedisService } from '../../../infrastructure/redis/redis.service';
import { CatalogProbeRunService } from '../../catalog/services/catalog-probe-run.service';
import { currentRoleRunsJobWorker } from '../../../common/utilities/research-role.utility';
import { describeErrorForLog } from '../../../common/utilities/describe-fetch-failure.utility';
import { MS_PER_DAY } from '../../governance/constants/research-governance.constants';
import { ResearchGovernanceSettingsService } from '../../governance/services/research-governance-settings.service';
import { runOnJobBudget } from '../../../common/utilities/deep-job-budget-scope.utility';
import { DeepAdmissionLimitsService } from '../services/deep-admission-limits.service';
import { DEFAULT_DEEP_ADMISSION_LIMITS } from '../utilities/deep-admission-limits.utility';
import { DeepJobNoticeService } from '../services/deep-job-notice.service';
import { DeepJobStep } from '../enums/deep-job-step.enum';
import { DeepJobStopReason } from '../enums/deep-job-stop-reason.enum';
import { ResearchJobRepository } from '../repositories/research-job.repository';
import { DeepResearchSettingsService } from '../services/deep-research-settings.service';
import { leaseUntilFor } from '../utilities/deep-job-limits.utility';
import { DEFAULT_DEEP_WORKER_LIMITS } from '../utilities/deep-worker-limits.utility';
import { DeepWorkerLimitsService } from '../services/deep-worker-limits.service';
import { DeepJobFinalizeManager } from './deep-job-finalize.manager';
import { DeepJobHandoverManager } from './deep-job-handover.manager';
import { DeepJobPauseManager } from './deep-job-pause.manager';
import { DeepJobSliceManager } from './deep-job-slice.manager';
import { type ResearchJob, ResearchJobBilling } from '../../../generated/prisma';
import type { DeepJobSliceContext, DeepWorkerLimits } from '../types/deep-research.types';

/**
 * Runs due jobs in this process. A job belongs to the worker holding its lease;
 * a worker that dies stops renewing it and another one resumes from the last
 * checkpoint. A clean shutdown gives its jobs back at once.
 */
@Injectable()
export class DeepJobWorkerManager implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(DeepJobWorkerManager.name);
  private readonly held = new Set<string>();
  private tickTimer: NodeJS.Timeout | null = null;
  private sweepTimer: NodeJS.Timeout | null = null;
  private pausedForMemory = false;
  private pausedForLoad = false;
  private claiming = false;
  private stopping = false;
  private lastTickOkAt: number | null = null;

  constructor(
    private readonly jobs: ResearchJobRepository,
    private readonly settings: DeepResearchSettingsService,
    private readonly governance: ResearchGovernanceSettingsService,
    private readonly slices: DeepJobSliceManager,
    private readonly finalizer: DeepJobFinalizeManager,
    private readonly handover: DeepJobHandoverManager,
    @Optional() private readonly workerLimits?: DeepWorkerLimitsService,
    @Optional() private readonly admissionLimits?: DeepAdmissionLimitsService,
    @Optional() private readonly redis?: RedisService,
    @Optional() private readonly catalogProbeRuns?: CatalogProbeRunService,
    @Optional() private readonly pauses?: DeepJobPauseManager,
    @Optional() private readonly notices?: DeepJobNoticeService,
  ) {}

  onApplicationBootstrap(): void {
    // The API container never runs jobs: only the `worker` role (and `all`, for development) does.
    if (!currentRoleRunsJobWorker()) {
      this.logger.log('research.deep job worker not started in this role');
      return;
    }
    this.scheduleTick();
    this.scheduleSweep();
  }

  /**
   * True while the job loop is ticking: the last tick ended without an error, no longer ago than three tick
   * intervals. The worker's heartbeat file is written only while this holds, so a dead timer chain or a database
   * that fails every claim lets the container health check turn unhealthy.
   */
  isTicking(now: number = Date.now()): boolean {
    // invariant(math): three missed ticks in a row, not one slow tick, mean the loop is not running.
    const MISSED_TICKS_TOLERATED = 3;
    return (
      this.lastTickOkAt !== null &&
      now - this.lastTickOkAt <= MISSED_TICKS_TOLERATED * this.limits().tickMs
    );
  }

  /** Called by Nest on SIGTERM (shutdown hooks): stop claiming and give every held job back at once. */
  async onModuleDestroy(): Promise<void> {
    this.stopping = true;
    this.catalogProbeRuns?.stop();
    for (const timer of [this.tickTimer, this.sweepTimer]) {
      if (timer !== null) {
        clearTimeout(timer);
      }
    }
    this.tickTimer = null;
    this.sweepTimer = null;
    if (this.held.size > 0) {
      await this.jobs.releaseTokens([...this.held]);
    }
  }

  /** Tells research-service `/health` this worker is ticking (status page). A Redis blink costs one missed beat, nothing else. */
  private markAlive(tickMs: number): void {
    // invariant(math): milliseconds per second and the three ticks a beat must outlive.
    const ttl = Math.max(RESEARCH_WORKER_ALIVE_TTL_SECONDS, Math.ceil((3 * tickMs) / 1000));
    void this.redis
      ?.setBounded(
        RESEARCH_WORKER_ALIVE_KEY,
        String(Date.now()),
        ttl,
        RESEARCH_WORKER_ALIVE_REDIS_TIMEOUT_MS,
      )
      .catch(() => {});
  }

  /** One reading of the worker limits; the seeded defaults when no registry is wired (a hand-built manager). */
  private limits(): DeepWorkerLimits {
    return this.workerLimits?.current() ?? DEFAULT_DEEP_WORKER_LIMITS;
  }

  /** Each wait is read again, so a changed tick or sweep interval applies at the next round. */
  private scheduleTick(): void {
    if (this.stopping) {
      return;
    }
    this.tickTimer = setTimeout(() => {
      void this.tick().finally(() => this.scheduleTick());
    }, this.limits().tickMs);
    this.tickTimer.unref();
  }

  private scheduleSweep(): void {
    if (this.stopping) {
      return;
    }
    this.sweepTimer = setTimeout(() => {
      void this.sweep().finally(() => this.scheduleSweep());
    }, this.limits().sweepIntervalMs);
    this.sweepTimer.unref();
  }

  /** True while the host is too busy to start more work (logged once per episode). */
  private underLoadPressure(limits: DeepWorkerLimits): boolean {
    const pressed = this.workerLimits?.underLoadPressure(limits) ?? false;
    if (pressed !== this.pausedForLoad) {
      this.pausedForLoad = pressed;
      this.logger.warn(
        pressed
          ? `research.deep load pause above=${String(limits.loadPausePercent)}%: no new work`
          : 'research.deep load pause over',
      );
    }
    return pressed;
  }

  /** True while the worker holds too much memory to start more work (logged once per episode). */
  private underMemoryPressure(limits: DeepWorkerLimits): boolean {
    const pressed = this.workerLimits?.underMemoryPressure(limits) ?? false;
    if (pressed !== this.pausedForMemory) {
      this.pausedForMemory = pressed;
      this.logger.warn(
        pressed
          ? `research.deep memory pause above=${String(limits.memoryPauseMb)}MB: no new work`
          : 'research.deep memory pause over',
      );
    }
    return pressed;
  }

  /** Claims every due job the platform has a slot for and runs each without waiting. */
  async tick(): Promise<void> {
    if (this.claiming || this.stopping) {
      return;
    }
    this.claiming = true;
    try {
      const limits = this.limits();
      // Jobs waiting for their report: window, resend (throttled inside; never throws).
      await this.handover.sweep();
      // Memory first: a job claimed now would only be given back, and would count as a resume.
      while (
        this.held.size < limits.jobsAtOnce &&
        !this.underMemoryPressure(limits) &&
        !this.underLoadPressure(limits)
      ) {
        const claimed = await this.claim();
        if (claimed === null) {
          break;
        }
        void this.drive(claimed.job, claimed.leaseToken);
      }
      this.lastTickOkAt = Date.now();
      this.markAlive(limits.tickMs);
      // The catalogue-wide probe shares this worker but never its tick: it runs on its own and never while memory is short.
      if (!this.pausedForMemory) {
        void this.catalogProbeRuns?.tick();
      }
    } catch (error) {
      this.logger.warn(`research.deep claim failed: ${describeErrorForLog(error)}`);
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
      const { retentionDays, expiryNoticeDays, settlementBatch } =
        this.admissionLimits?.current() ?? DEFAULT_DEEP_ADMISSION_LIMITS;
      const now = new Date();
      const before = new Date(now.getTime() - retentionDays * MS_PER_DAY);
      // A gone account's rows are deleted first, so retention never gets to them.
      const deleted = await this.inBatches(settlementBatch, () =>
        this.jobs.deleteSettledOfGoneAccounts(settlementBatch),
      );
      // Dated first, so every report is emptied by its own date; this also dates the jobs finished before dates existed.
      await this.inBatches(settlementBatch, () =>
        this.jobs.stampReportExpiry(retentionDays, settlementBatch),
      );
      const emptied = await this.inBatches(settlementBatch, () =>
        this.jobs.emptyExpired(before, now, settlementBatch),
      );
      await this.inBatches(settlementBatch, () =>
        this.tellExpiring(expiryNoticeDays, settlementBatch, now),
      );
      if (emptied + deleted > 0) {
        this.logger.log(
          `research.deep swept emptied=${String(emptied)} deleted=${String(deleted)}`,
        );
      }
    } catch (error) {
      this.logger.warn(`research.deep sweep failed: ${describeErrorForLog(error)}`);
    }
  }

  /** Tells owners once that a report is close to its delete date. Returns how many were told; a failed one waits for the next sweep. */
  private async tellExpiring(days: number, take: number, now: Date): Promise<number> {
    if (days === 0 || this.notices === undefined) {
      return 0;
    }
    const until = new Date(now.getTime() + days * MS_PER_DAY);
    let told = 0;
    for (const job of await this.jobs.listExpiring(now, until, take)) {
      // Marked only after the hand-over: a crash in between sends it again and auth-service drops the repeat.
      if (await this.notices.notifyExpiring(job)) {
        await this.jobs.markExpiryNotice(job.id, now);
        told += 1;
      }
    }
    return told;
  }

  /** Repeats a step until it handles less than a full batch. Every handled row stops matching, so it always ends. */
  private async inBatches(size: number, step: () => Promise<number>): Promise<number> {
    let total = 0;
    let handled = size;
    while (handled >= size && !this.stopping) {
      handled = await step();
      total += handled;
    }
    return total;
  }

  private async claim(): Promise<{ job: ResearchJob; leaseToken: string } | null> {
    const { settings } = await this.settings.current();
    const leaseToken = randomUUID();
    const now = new Date();
    const job = await this.jobs.claimNext(
      leaseToken,
      now,
      leaseUntilFor(settings.searchIntervalMs, now, this.limits()),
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
      this.logger.error(`research.deep slice failed job=${job.id}: ${describeErrorForLog(error)}`);
      await this.giveBack(job.id, leaseToken, this.limits().backoffBaseMs, true);
    } finally {
      this.held.delete(leaseToken);
    }
  }

  private runOneSlice(
    job: ResearchJob,
    leaseToken: string,
    settings: DeepJobSliceContext['settings'],
    limits: DeepWorkerLimits,
    prices: DeepJobSliceContext['prices'],
  ): ReturnType<DeepJobSliceManager['run']> {
    return runOnJobBudget(
      job.userId,
      () => this.slices.run({ job, leaseToken, settings, limits, prices, startedAt: Date.now() }),
      job.billing === ResearchJobBilling.INCLUDED,
    );
  }

  /** Every slice reads the settings again, so a switch-off or new price applies to a running job. */
  private async runSlices(first: ResearchJob, leaseToken: string): Promise<void> {
    let job = first;
    while (!this.stopping) {
      const limits = this.limits();
      if (this.underMemoryPressure(limits)) {
        // Wait instead of starting a slice that could push the container over its limit.
        await this.giveBack(job.id, leaseToken, limits.memoryWaitMs, false);
        return;
      }
      if (this.underLoadPressure(limits)) {
        // A busy host slows the job down: it waits and is tried again, it never fails.
        await this.giveBack(job.id, leaseToken, limits.loadWaitMs, false);
        return;
      }
      const [{ settings }, governance] = await Promise.all([
        this.settings.current(),
        this.governance.current(),
      ]);
      // The job's searches and page reads run on its own budget, not the owner's allowance (ADR-307).
      const result = await this.runOneSlice(
        job,
        leaseToken,
        settings,
        limits,
        governance.settings.unitCosts,
      );
      if (result.step === DeepJobStep.LOST) {
        return;
      }
      if (result.step === DeepJobStep.STOP) {
        await this.finalizer.finalize(result.job, leaseToken, result.reason);
        return;
      }
      if (result.step === DeepJobStep.PAUSE) {
        await (this.pauses === undefined
          ? this.finalizer.finalize(result.job, leaseToken, DeepJobStopReason.COST_CAP)
          : this.pauses.atLimit(result.job, leaseToken));
        return;
      }
      if (result.step === DeepJobStep.PAUSE_FOR_OWNER) {
        await this.pauses?.stopForOwner(result.job, leaseToken);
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
      this.logger.warn(`research.deep release failed job=${jobId}: ${describeErrorForLog(error)}`);
    }
  }
}
