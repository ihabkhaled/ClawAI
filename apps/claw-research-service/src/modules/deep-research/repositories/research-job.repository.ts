import { Injectable } from '@nestjs/common';

import { withoutNul, withoutNulDeep } from '../../../common/utilities/without-nul.utility';
import { ResearchRunStatus } from '../../../common/enums/research-run-status.enum';
import { ResearchWorkflowKind } from '../../../common/enums/research-workflow-kind.enum';
import { toInputJson } from '../../../common/utilities/prisma-json.utility';
import {
  Prisma,
  ResearchCostOrigin,
  ResearchCostStatus,
  type ResearchJob,
  ResearchJobStatus,
} from '../../../generated/prisma';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { runLedgerKey } from '../../governance/utilities/spend-cost.utility';
import { DEEP_JOB_LOCK_KEY } from '../constants/deep-research.constants';
import {
  ACTIVE_JOB_STATUSES as ACTIVE,
  dueJob,
  NEVER_RAN_JOB as NEVER_RAN,
  DEEP_JOB_TX_OPTIONS as TX_OPTIONS,
  unownedJob as unowned,
} from '../utilities/deep-job-queries.utility';
import type {
  DeepJobAdminUsage,
  DeepJobCheckpoint,
  DeepJobFinal,
  DeepJobOpenDecision,
  DeepJobOpenInput,
  DeepJobOpenResult,
  DeepJobReport,
  DeepJobUsage,
  DeepJobUsageWindow,
} from '../types/deep-research.types';

/**
 * Background research jobs. Pure data access. Every write of a running job is
 * fenced by its lease token, so a worker that lost the job can change nothing.
 */
@Injectable()
export class ResearchJobRepository {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Reads the load, lets the caller decide, and creates the run, the job and its
   * cost row, all under one platform-wide lock: two starts cannot take the last slot.
   */
  async openLocked(
    window: DeepJobUsageWindow,
    decide: (usage: DeepJobUsage) => DeepJobOpenDecision,
  ): Promise<DeepJobOpenResult> {
    return this.prisma.$transaction(async (tx) => {
      await this.lock(tx);
      const decision = decide(await this.usageOf(tx, window));
      return decision.refusal !== null
        ? { refusal: decision.refusal, job: null }
        : { refusal: null, job: await this.create(tx, decision.input) };
    }, TX_OPTIONS);
  }

  async usage(window: DeepJobUsageWindow): Promise<DeepJobUsage> {
    return this.prisma.$transaction((tx) => this.usageOf(tx, window), TX_OPTIONS);
  }

  async findById(id: string): Promise<ResearchJob | null> {
    return this.prisma.researchJob.findUnique({ where: { id } });
  }

  async findOwned(id: string, userId: string): Promise<ResearchJob | null> {
    return this.prisma.researchJob.findFirst({ where: { id, userId, deletedAt: null } });
  }

  async listOwned(userId: string, take: number): Promise<ResearchJob[]> {
    return this.prisma.researchJob.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      take,
    });
  }

  async requestCancel(id: string, userId: string): Promise<void> {
    await this.prisma.researchJob.updateMany({
      where: { id, userId, status: { in: ACTIVE } },
      data: { cancelRequested: true },
    });
  }

  /** Takes one named job when nobody holds it (an immediate cancel). */
  async claimById(
    id: string,
    leaseToken: string,
    now: Date,
    leaseUntil: Date,
  ): Promise<ResearchJob | null> {
    const taken = await this.prisma.researchJob.updateMany({
      where: { id, status: { in: ACTIVE }, ...unowned(now) },
      data: { leaseToken, leaseUntil, status: ResearchJobStatus.RUNNING },
    });
    return taken.count === 1 ? this.findById(id) : null;
  }

  /**
   * The oldest job that is due, when the platform still has a slot. Taking over
   * a job its owner never gave back (a crash) counts a restart.
   */
  async claimNext(
    leaseToken: string,
    now: Date,
    leaseUntil: Date,
    maxConcurrent: number,
  ): Promise<ResearchJob | null> {
    return this.prisma.$transaction(async (tx) => {
      await this.lock(tx);
      const held = await tx.researchJob.count({
        where: { status: ResearchJobStatus.RUNNING, leaseUntil: { gte: now } },
      });
      if (held >= maxConcurrent) {
        return null;
      }
      const next = await tx.researchJob.findFirst({
        where: dueJob(now),
        orderBy: { createdAt: 'asc' },
      });
      return next === null
        ? null
        : tx.researchJob.update({
            where: { id: next.id },
            data: {
              leaseToken,
              leaseUntil,
              status: ResearchJobStatus.RUNNING,
              startedAt: next.startedAt ?? now,
              ...(next.leaseToken === null ? {} : { resumeCount: { increment: 1 } }),
            },
          });
    }, TX_OPTIONS);
  }

  /** Extends the lease; null when this worker no longer owns the job. */
  async heartbeat(
    id: string,
    leaseToken: string,
    leaseUntil: Date,
  ): Promise<{ cancelRequested: boolean } | null> {
    const kept = await this.prisma.researchJob.updateMany({
      where: { id, leaseToken, status: ResearchJobStatus.RUNNING },
      data: { leaseUntil },
    });
    return kept.count === 1
      ? this.prisma.researchJob.findUnique({ where: { id }, select: { cancelRequested: true } })
      : null;
  }

  /** Counters, sources and the cost row in one transaction. Null when the lease is lost. */
  async checkpoint(input: DeepJobCheckpoint): Promise<ResearchJob | null> {
    return this.prisma.$transaction(async (tx) => {
      const fenced = await tx.researchJob.updateMany({
        where: {
          id: input.jobId,
          leaseToken: input.leaseToken,
          status: ResearchJobStatus.RUNNING,
        },
        data: withoutNulDeep(this.checkpointData(input)),
      });
      if (fenced.count !== 1) {
        return null;
      }
      await this.writeSources(tx, input);
      const sourcesFound = await tx.researchJobSource.count({ where: { jobId: input.jobId } });
      const job = await tx.researchJob.update({
        where: { id: input.jobId },
        data: { sourcesFound },
      });
      await this.writeLedger(tx, job);
      return job;
    }, TX_OPTIONS);
  }

  /**
   * Gives the job back until `nextRunAt`. `failed` counts like a restart, so an
   * erroring job ends. False (and nothing changed) when a cancel is waiting.
   */
  async release(
    id: string,
    leaseToken: string,
    nextRunAt: Date,
    failed: boolean,
  ): Promise<boolean> {
    const released = await this.prisma.researchJob.updateMany({
      where: { id, leaseToken, cancelRequested: false },
      data: {
        leaseToken: null,
        leaseUntil: null,
        nextRunAt,
        ...(failed ? { resumeCount: { increment: 1 } } : {}),
      },
    });
    return released.count === 1;
  }

  /** A clean shutdown gives every held job back, so a deploy does not count as a crash. */
  async releaseTokens(leaseTokens: string[]): Promise<void> {
    await this.prisma.researchJob.updateMany({
      where: { leaseToken: { in: leaseTokens } },
      data: { leaseToken: null, leaseUntil: null },
    });
  }

  /** The job's end, its research run and its cost row. False when the lease is lost. */
  async finalize(final: DeepJobFinal): Promise<boolean> {
    return this.prisma.$transaction(async (tx) => {
      const fenced = await tx.researchJob.updateMany({
        where: { id: final.job.id, leaseToken: final.leaseToken, status: { in: ACTIVE } },
        data: {
          status: final.status,
          stopReason: final.stopReason,
          finishedAt: final.now,
          leaseToken: null,
          leaseUntil: null,
          reservedMicroUsd: 0n,
        },
      });
      if (fenced.count !== 1) {
        return false;
      }
      await this.closeRun(tx, final);
      return true;
    }, TX_OPTIONS);
  }

  /** The report of a finished job and what writing it cost. The job's result is not touched. */
  async saveReport(id: string, report: DeepJobReport, costMicroUsd: number): Promise<void> {
    await this.prisma.researchJob.updateMany({
      where: { id },
      data: {
        report: toInputJson(withoutNulDeep(report)),
        costMicroUsd: { increment: costMicroUsd },
      },
    });
  }

  async deleteFinishedBefore(before: Date): Promise<number> {
    const removed = await this.prisma.researchJob.deleteMany({
      where: { finishedAt: { lt: before } },
    });
    return removed.count;
  }

  /** How many `research_sources` rows this run already has in this chat. */
  async countAttached(runId: string, userId: string, threadId: string): Promise<number> {
    return this.prisma.researchSource.count({ where: { runId, userId, threadId } });
  }

  async setThread(id: string, userId: string, threadId: string): Promise<void> {
    await this.prisma.researchJob.updateMany({ where: { id, userId }, data: { threadId } });
  }

  async adminUsage(dayStart: Date, monthStart: Date): Promise<DeepJobAdminUsage> {
    const [activeJobs, queuedJobs, jobsToday, spent] = await Promise.all([
      this.prisma.researchJob.count({ where: { status: ResearchJobStatus.RUNNING } }),
      this.prisma.researchJob.count({ where: { status: ResearchJobStatus.QUEUED } }),
      this.prisma.researchJob.count({
        where: { createdAt: { gte: dayStart }, NOT: NEVER_RAN },
      }),
      this.prisma.researchJob.aggregate({
        where: { createdAt: { gte: monthStart } },
        _sum: { costMicroUsd: true },
      }),
    ]);
    return {
      activeJobs,
      queuedJobs,
      jobsToday,
      monthCostMicroUsd: Number(spent._sum.costMicroUsd ?? 0),
    };
  }

  private async lock(tx: Prisma.TransactionClient): Promise<void> {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${DEEP_JOB_LOCK_KEY}, 0))`;
  }

  private async usageOf(
    tx: Prisma.TransactionClient,
    window: DeepJobUsageWindow,
  ): Promise<DeepJobUsage> {
    const { userId, dayStart, monthStart } = window;
    const userActive = await tx.researchJob.count({ where: { userId, status: { in: ACTIVE } } });
    const queued = await tx.researchJob.count({ where: { status: ResearchJobStatus.QUEUED } });
    const jobsToday = await tx.researchJob.count({
      where: { createdAt: { gte: dayStart }, NOT: NEVER_RAN },
    });
    const userMonthJobs = await tx.researchJob.count({
      where: { userId, createdAt: { gte: monthStart }, NOT: NEVER_RAN },
    });
    const userStartsToday = await tx.researchJob.count({
      where: { userId, createdAt: { gte: dayStart } },
    });
    return {
      userActive,
      queued,
      jobsToday,
      userMonthJobs,
      userStartsToday,
      platformCommittedMicroUsd: await this.committedOf(tx, monthStart),
      userMonthSpentMicroUsd: await this.userSpentOf(tx, userId, monthStart),
    };
  }

  /** Finished jobs of the month at what they cost, active ones at what they may still cost. */
  private async committedOf(tx: Prisma.TransactionClient, monthStart: Date): Promise<number> {
    const finished = await tx.researchJob.aggregate({
      where: { createdAt: { gte: monthStart }, status: { notIn: ACTIVE } },
      _sum: { costMicroUsd: true },
    });
    const active = await tx.researchJob.findMany({
      where: { status: { in: ACTIVE } },
      select: { costMicroUsd: true, reservedMicroUsd: true },
    });
    return active.reduce(
      (total, job) =>
        total +
        Number(job.costMicroUsd > job.reservedMicroUsd ? job.costMicroUsd : job.reservedMicroUsd),
      Number(finished._sum.costMicroUsd ?? 0),
    );
  }

  private async userSpentOf(
    tx: Prisma.TransactionClient,
    userId: string,
    monthStart: Date,
  ): Promise<number> {
    const spent = await tx.researchCostEntry.aggregate({
      where: { userId, startedAt: { gte: monthStart } },
      _sum: { costMicroUsd: true, heldMicroUsd: true },
    });
    return Number(spent._sum.costMicroUsd ?? 0) + Number(spent._sum.heldMicroUsd ?? 0);
  }

  private async create(
    tx: Prisma.TransactionClient,
    input: DeepJobOpenInput,
  ): Promise<ResearchJob> {
    const run = await tx.researchRun.create({
      data: {
        userId: input.userId,
        workflow: ResearchWorkflowKind.SEARCH_THEN_FETCH,
        intent: withoutNul(input.topic),
        status: ResearchRunStatus.RUNNING,
        threadId: input.threadId,
      },
    });
    const job = await tx.researchJob.create({ data: withoutNulDeep(this.jobData(run.id, input)) });
    await tx.researchCostEntry.create({
      data: {
        ledgerKey: runLedgerKey(run.id),
        origin: ResearchCostOrigin.RUN,
        status: ResearchCostStatus.RUNNING,
        userId: input.userId,
        runId: run.id,
        threadId: input.threadId,
        jobRef: input.threadId === null ? `deep:${job.id}` : null,
        planSlug: input.planSlug,
        heldMicroUsd: BigInt(input.reserveMicroUsd),
        startedAt: input.now,
      },
    });
    return job;
  }

  private jobData(runId: string, input: DeepJobOpenInput): Prisma.ResearchJobCreateInput {
    const { caps } = input;
    return {
      userId: input.userId,
      runId,
      threadId: input.threadId,
      topic: input.topic,
      questions: input.questions,
      planSlug: input.planSlug,
      maxQueries: caps.maxQueries,
      maxPages: caps.maxPages,
      maxMinutes: caps.maxMinutes,
      maxCostMicroUsd: caps.maxCostMicroUsd === null ? null : BigInt(caps.maxCostMicroUsd),
      reservedMicroUsd: BigInt(input.reserveMicroUsd),
      planState: toInputJson(input.planState),
      nextRunAt: input.now,
      expiresAt: input.expiresAt,
      createdAt: input.now,
    };
  }

  private checkpointData(input: DeepJobCheckpoint): Prisma.ResearchJobUpdateManyMutationInput {
    const added = Object.fromEntries(
      Object.entries(input.add).map(([field, value]) => [
        field,
        { increment: field === 'costMicroUsd' ? BigInt(value) : value },
      ]),
    );
    return {
      ...added,
      leaseUntil: input.leaseUntil,
      ...(input.planState === undefined ? {} : { planState: toInputJson(input.planState) }),
      ...(input.consecutiveFailures === undefined
        ? {}
        : { consecutiveFailures: input.consecutiveFailures }),
      ...(input.progressed === true ? { resumeCount: 0 } : {}),
    };
  }

  private async writeSources(
    tx: Prisma.TransactionClient,
    input: DeepJobCheckpoint,
  ): Promise<void> {
    const { jobId } = input;
    for (const hit of input.hits ?? []) {
      await tx.researchJobSource.upsert({
        where: { jobId_canonicalKey: { jobId, canonicalKey: hit.canonicalKey } },
        create: withoutNulDeep({ ...hit, jobId }),
        update: { score: { increment: hit.score } },
      });
    }
    if ((input.triedSourceIds?.length ?? 0) > 0) {
      await tx.researchJobSource.updateMany({
        where: { jobId, id: { in: [...(input.triedSourceIds ?? [])] } },
        data: { fetchTried: true },
      });
    }
    for (const { id, ...page } of input.readPages ?? []) {
      await tx.researchJobSource.updateMany({
        where: { jobId, id },
        data: withoutNulDeep({ ...page, fetched: true }),
      });
    }
  }

  /** The cost row follows the job, so the admin report and money budgets see it while it runs. */
  private async writeLedger(tx: Prisma.TransactionClient, job: ResearchJob): Promise<void> {
    const held = job.reservedMicroUsd - job.costMicroUsd;
    await tx.researchCostEntry.updateMany({
      where: { ledgerKey: runLedgerKey(job.runId) },
      data: {
        searchCalls: job.searchCalls,
        platformCalls: job.platformCalls,
        pageFetches: job.pageFetches,
        costMicroUsd: job.costMicroUsd,
        heldMicroUsd: held > 0n ? held : 0n,
      },
    });
  }

  private async closeRun(tx: Prisma.TransactionClient, final: DeepJobFinal): Promise<void> {
    const completed = final.bundle !== null;
    await tx.researchRun.updateMany({
      where: { id: final.job.runId },
      data: {
        status: completed ? ResearchRunStatus.COMPLETED : ResearchRunStatus.FAILED,
        completedAt: final.now,
        errorMessage: final.errorMessage,
        ...(final.bundle === null ? {} : { bundle: toInputJson(withoutNulDeep(final.bundle)) }),
      },
    });
    await tx.researchCostEntry.updateMany({
      where: { ledgerKey: runLedgerKey(final.job.runId) },
      data: {
        status: completed ? ResearchCostStatus.COMPLETED : ResearchCostStatus.FAILED,
        searchCalls: final.job.searchCalls,
        platformCalls: final.job.platformCalls,
        pageFetches: final.job.pageFetches,
        costMicroUsd: final.job.costMicroUsd,
        heldMicroUsd: 0n,
        completedAt: final.now,
      },
    });
  }
}
