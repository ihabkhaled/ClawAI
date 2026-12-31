import { and, or } from '@prisma/orm-postgres/orm-client';
import { requireRow } from '@claw/shared-utilities';
import { PLAN_SLUG_FREE } from '@claw/shared-constants';
import { Injectable } from '@nestjs/common';

import { contentHashOf } from '../../../common/utilities/content-hash.utility';
import { withoutNul, withoutNulDeep } from '../../../common/utilities/without-nul.utility';
import { ResearchRunStatus } from '../../../common/enums/research-run-status.enum';
import { ResearchWorkflowKind } from '../../../common/enums/research-workflow-kind.enum';
import { toInputJson } from '../../../common/utilities/prisma-json.utility';
import {
  ResearchCostOrigin,
  ResearchCostStatus,
  type ResearchJob,
  type ResearchJobCreateInput,
  ResearchJobRemoval,
  ResearchJobStatus,
  type ResearchJobUpdateInput,
  ResearchReadRoute,
} from '../../../generated/prisma';
import type { PrismaSession } from '../../../generated/prisma/client';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { runLedgerKey } from '../../governance/utilities/spend-cost.utility';
import { sourceColumnsOf } from '../utilities/deep-job-sources.utility';
import {
  DEEP_JOB_ADMITTING_STAGE,
  DEEP_JOB_NOT_YET_DUE,
  DEEP_JOB_RELEASING_STAGE,
} from '../constants/deep-admission.constants';
import { DEEP_JOB_BIGINT_COUNTERS, DEEP_QUEUE_ORDER } from '../constants/deep-research.constants';
import {
  ACTIVE_JOB_STATUSES as ACTIVE,
  countedJob,
  dueJob,
  FINISHED_JOB_STATUSES as FINISHED,
  PENDING_ADMISSION_STAGES as PENDING,
  readableJob,
  RUNNABLE_JOB_STATUSES as RUNNABLE,
  DEEP_JOB_TX_OPTIONS as TX_OPTIONS,
  unownedJob as unowned,
  VISIBLE_JOB as VISIBLE,
} from '../utilities/deep-job-queries.utility';
import {
  REMOVED_JOB_TEXTS,
  REMOVED_REPORT,
  writtenReport,
} from '../utilities/deep-job-removal.utility';
import { stripPlanStates } from '../utilities/deep-job-removal-write.utility';
import { atLimitColumnsOf } from '../utilities/deep-job-pause.utility';
import { lockPlatformMoney, platformCommittedOf } from '../utilities/deep-platform-money.utility';
import { knownPricePolicy } from '../utilities/deep-price-policy.utility';
import type { ResearchJobCondition } from '../types/deep-job-condition.types';
import type {
  DeepJobActivation,
  DeepJobAdminUsage,
  DeepJobBigintCounter,
  DeepJobCheckpoint,
  DeepJobCounter,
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
   * Writes a start down BEFORE auth-service is asked, under one platform-wide lock: the load is read, the
   * caller decides, and the run, the pending job (never shown, never run) and its cost row are created together.
   * The unique request key makes the write the winner of a race: the loser finds the row and creates nothing.
   * Nothing is held at auth-service yet, so a process that dies after this leaves only a pending row, which the
   * sweep releases and removes.
   */
  async openPending(
    window: DeepJobUsageWindow,
    requestKey: string,
    decide: (usage: DeepJobUsage) => DeepJobOpenDecision,
  ): Promise<DeepJobOpenResult> {
    return this.prisma.transaction(async (tx) => {
      await lockPlatformMoney(tx);
      const existing = await tx.orm.public.ResearchJob.where({ requestKey }).first();
      if (existing !== null) {
        return { refusal: null, job: existing, existing: true };
      }
      const decision = decide(await this.usageOf(tx, window));
      return decision.refusal !== null
        ? { refusal: decision.refusal, job: null, existing: false }
        : { refusal: null, job: await this.create(tx, decision.input), existing: false };
    }, TX_OPTIONS);
  }

  async findByRequestKey(requestKey: string): Promise<ResearchJob | null> {
    return this.prisma.orm.public.ResearchJob.where({ requestKey }).first();
  }

  /**
   * auth-service said yes: the pending row becomes a real, queued job. Only the one request that finds the row
   * still pending wins (count 1); a late activation after the sweep claimed the row gets false.
   */
  async activate(input: DeepJobActivation): Promise<boolean> {
    return this.prisma.transaction(async (tx) => {
      const { caps } = input;
      const won = await tx.orm.public.ResearchJob.where({
        id: input.jobId,
        stage: DEEP_JOB_ADMITTING_STAGE,
      }).updateAndCount({
        stage: null,
        billing: input.billing,
        size: input.size,
        priceMicroUsd: BigInt(input.priceMicroUsd),
        maxQueries: caps.maxQueries,
        maxPages: caps.maxPages,
        maxMinutes: caps.maxMinutes,
        maxCostMicroUsd: caps.maxCostMicroUsd === null ? null : BigInt(caps.maxCostMicroUsd),
        reservedMicroUsd: BigInt(input.reserveMicroUsd),
        planSlug: input.planSlug,
        openTier: input.openTier,
        pricePolicyVersion: input.pricePolicyVersion,
        ...(input.optionCaps === undefined ? {} : { optionCaps: input.optionCaps }),
        ...(input.finalizationReserveMicroUsd === undefined
          ? {}
          : { finalizationReserveMicroUsd: BigInt(input.finalizationReserveMicroUsd) }),
        ...atLimitColumnsOf(input.atLimit),
        ...(input.reportRetentionDays === undefined
          ? {}
          : { reportRetentionDays: input.reportRetentionDays }),
        nextRunAt: input.now,
        expiresAt: input.expiresAt,
      });
      if (won !== 1) {
        return false;
      }
      const job = requireRow(
        await tx.orm.public.ResearchJob.where({ id: input.jobId }).first(),
        'ResearchJob',
      );
      await tx.orm.public.ResearchCostEntry.where({
        ledgerKey: runLedgerKey(job.runId),
      }).updateAndCount({
        heldMicroUsd: BigInt(input.reserveMicroUsd),
        planSlug: input.planSlug,
      });
      return true;
    }, TX_OPTIONS);
  }

  /** A refused or abandoned start leaves nothing behind: no job, no run, no cost row, no daily-start count. */
  async discardPending(id: string): Promise<boolean> {
    return this.prisma.transaction(async (tx) => {
      const job = await tx.orm.public.ResearchJob.where({ id })
        .where((pending) => pending.stage.in(PENDING))
        .first();
      if (job === null) {
        return false;
      }
      await tx.orm.public.ResearchCostEntry.where({
        ledgerKey: runLedgerKey(job.runId),
      }).deleteAndCount();
      requireRow(await tx.orm.public.ResearchJob.where({ id }).deleteFirst(), 'ResearchJob');
      await tx.orm.public.ResearchRun.where({ id: job.runId }).deleteAndCount();
      return true;
    }, TX_OPTIONS);
  }

  /**
   * Pending starts nobody finished. Each is claimed (ADMITTING to RELEASING) before its hold is released, so a
   * late retry of the same request can no longer activate a job whose hold is being given back.
   */
  async claimStalePending(before: Date, take: number): Promise<ResearchJob[]> {
    const rows = await this.prisma.orm.public.ResearchJob.where((job) =>
      and(job.stage.in(PENDING), job.createdAt.lt(before), knownPricePolicy()(job)),
    )
      .orderBy((job) => job.createdAt.asc())
      .limit(take)
      .all();
    const claimed: ResearchJob[] = [];
    for (const row of rows) {
      if (row.stage === DEEP_JOB_RELEASING_STAGE) {
        claimed.push(row);
        continue;
      }
      // One conditional write: of two sweeps (or a sweep and a late activation) exactly one takes the row.
      const won = await this.prisma.orm.public.ResearchJob.where({
        id: row.id,
        stage: DEEP_JOB_ADMITTING_STAGE,
      }).updateAndCount({ stage: DEEP_JOB_RELEASING_STAGE });
      if (won === 1) {
        claimed.push(row);
      }
    }
    return claimed;
  }

  /** Ended jobs that still owe auth-service a settlement and that this image can settle, oldest first. */
  async unsettled(take: number): Promise<ResearchJob[]> {
    return (
      this.prisma.orm.public.ResearchJob.where((job) =>
        and(job.status.in(FINISHED), job.settledAt.isNull(), knownPricePolicy()(job)),
      )
        // `leaseUntil` of an ended job is free: it holds the time of the last failed settlement try, so jobs
        // never tried come first and a job auth-service keeps refusing cannot fill every round.
        .orderBy([(job) => job.leaseUntil.asc({ nulls: 'first' }), (job) => job.finishedAt.asc()])
        .limit(take)
        .all()
    );
  }

  /** A settlement try that failed for this one job: it moves behind the jobs not tried yet. */
  async noteSettleTry(id: string, now: Date): Promise<void> {
    await this.prisma.orm.public.ResearchJob.where({ id, settledAt: null }).updateAndCount({
      leaseUntil: now,
    });
  }

  /** When the oldest job this image still owes a settlement ended; null when nothing is owed. */
  async oldestUnsettledSince(): Promise<Date | null> {
    const row = await this.prisma.orm.public.ResearchJob.where((job) =>
      and(job.status.in(FINISHED), job.settledAt.isNull(), knownPricePolicy()(job)),
    )
      .orderBy((job) => job.finishedAt.asc())
      .select('finishedAt')
      .first();
    return row?.finishedAt ?? null;
  }

  /** True only for the caller that recorded the settlement, so audit and counters are written once. */
  async markSettled(id: string, now: Date): Promise<boolean> {
    const done = await this.prisma.orm.public.ResearchJob.where({
      id,
      settledAt: null,
    }).updateAndCount({ settledAt: now });
    return done === 1;
  }

  /** Waiting jobs in the order the worker claims them: first come, first served, whatever the plan. */
  async queuedOrder(): Promise<string[]> {
    const rows = await this.prisma.orm.public.ResearchJob.where((job) =>
      and(job.status.eq(ResearchJobStatus.QUEUED), VISIBLE(job), knownPricePolicy()(job)),
    )
      .orderBy(DEEP_QUEUE_ORDER)
      .select('id')
      .all();
    return rows.map((row) => row.id);
  }

  async runningCount(): Promise<number> {
    return this.prisma.orm.public.ResearchJob.where({ status: ResearchJobStatus.RUNNING })
      .aggregate((agg) => ({ total: agg.count() }))
      .then(({ total }) => total);
  }

  /**
   * An owner's delete of a FINISHED job: its texts are wiped, its counters stay (they feed the daily start
   * limit), `deletedAt` hides it. False when it is not finished, is not theirs or is already deleted. The fact that a
   * report existed always stays, settled or not: a job still owed is charged for it, and the refund figures count it right.
   */
  async softDelete(id: string, userId: string, now: Date): Promise<boolean> {
    return this.prisma.transaction(async (tx) => {
      const owned: ResearchJobCondition = (job) =>
        and(job.id.eq(id), job.userId.eq(userId), job.status.in(FINISHED), readableJob(now)(job));
      const job = await tx.orm.public.ResearchJob.where(owned).select('runId').first();
      // Hiding comes first: it locks the row, so a late report cannot slip in between the two writes.
      const hidden =
        job === null
          ? 0
          : await this.hide(tx, owned, { deletedAt: now, removal: ResearchJobRemoval.OWNER }, [id]);
      return job !== null && hidden > 0;
    }, TX_OPTIONS);
  }

  /** A WRITING job cancelled by its owner: no worker holds it, so it ends here. False when it was not WRITING
   *  or follows a price rule this image does not run. */
  async cancelWriting(id: string, userId: string, stopReason: string, now: Date): Promise<boolean> {
    const done = await this.prisma.orm.public.ResearchJob.where({
      id,
      userId,
      status: ResearchJobStatus.WRITING,
    })
      .where(knownPricePolicy())
      .updateAndCount({
        status: ResearchJobStatus.CANCELLED,
        stopReason,
        finishedAt: now,
        cancelRequested: true,
        reservedMicroUsd: 0n,
      });
    return done === 1;
  }

  async usage(window: DeepJobUsageWindow): Promise<DeepJobUsage> {
    return this.prisma.transaction((tx) => this.usageOf(tx, window), TX_OPTIONS);
  }

  async findById(id: string): Promise<ResearchJob | null> {
    return this.prisma.orm.public.ResearchJob.where({ id }).first();
  }

  async findOwned(id: string, userId: string): Promise<ResearchJob | null> {
    return this.prisma.orm.public.ResearchJob.where({ id, userId })
      .where(readableJob(new Date()))
      .first();
  }

  async listOwned(userId: string, take: number): Promise<ResearchJob[]> {
    return this.prisma.orm.public.ResearchJob.where({ userId })
      .where(readableJob(new Date()))
      .orderBy((job) => job.createdAt.desc())
      .limit(take)
      .all();
  }

  /** Whether this person still has a job to open: their history stays reachable when they may start no new one. */
  async hasOwned(userId: string): Promise<boolean> {
    const found = await this.prisma.orm.public.ResearchJob.where({ userId })
      .where(readableJob(new Date()))
      .select('id')
      .first();
    return found !== null;
  }

  /** Writes the owner's wish down on any job that has not ended, also one that only a newer image can end. */
  async requestCancel(id: string, userId: string): Promise<void> {
    await this.prisma.orm.public.ResearchJob.where({ id, userId })
      .where((job) => job.status.notIn(FINISHED))
      .updateAndCount({ cancelRequested: true });
  }

  /**
   * Writes "finish now" down on a job that searches or waits to. Once, and never over a cancel. From then on no paid
   * call starts and the job goes to its report.
   */
  async requestFinish(id: string, userId: string, stopReason: string): Promise<boolean> {
    const asked = await this.prisma.orm.public.ResearchJob.where({
      id,
      userId,
      cancelRequested: false,
      finishReason: null,
    })
      .where((job) => and(job.status.in(RUNNABLE), knownPricePolicy()(job)))
      .updateAndCount({ finishReason: stopReason });
    return asked === 1;
  }

  /** Takes one named job when nobody holds it (an immediate cancel or finish). */
  async claimById(
    id: string,
    leaseToken: string,
    now: Date,
    leaseUntil: Date,
  ): Promise<ResearchJob | null> {
    const taken = await this.prisma.orm.public.ResearchJob.where({ id })
      .where((job) => and(job.status.in(RUNNABLE), unowned(now)(job), knownPricePolicy()(job)))
      .updateAndCount({ leaseToken, leaseUntil, status: ResearchJobStatus.RUNNING });
    return taken === 1 ? this.findById(id) : null;
  }

  /**
   * The oldest accepted job that is due (`DEEP_QUEUE_ORDER`), when the platform still has a slot. Taking over
   * a job its owner never gave back (a crash) counts a restart.
   */
  async claimNext(
    leaseToken: string,
    now: Date,
    leaseUntil: Date,
    maxConcurrent: number,
  ): Promise<ResearchJob | null> {
    return this.prisma.transaction(async (tx) => {
      await lockPlatformMoney(tx);
      const held = (
        await tx.orm.public.ResearchJob.where({ status: ResearchJobStatus.RUNNING })
          .where((job) => job.leaseUntil.gte(now))
          .aggregate((agg) => ({ total: agg.count() }))
      ).total;
      if (held >= maxConcurrent) {
        return null;
      }
      const next = await tx.orm.public.ResearchJob.where(dueJob(now))
        .orderBy(DEEP_QUEUE_ORDER)
        .first();
      if (next === null) {
        return null;
      }
      const claimed = await tx.orm.public.ResearchJob.where({ id: next.id }).updateFirst(
        (job, { fns }) => ({
          leaseToken,
          leaseUntil,
          status: ResearchJobStatus.RUNNING,
          startedAt: next.startedAt ?? now,
          ...(next.leaseToken === null ? {} : { resumeCount: fns.add(job.resumeCount, 1) }),
        }),
      );
      return requireRow(claimed, 'ResearchJob');
    }, TX_OPTIONS);
  }

  /** Extends the lease; null when this worker no longer owns the job. */
  async heartbeat(
    id: string,
    leaseToken: string,
    leaseUntil: Date,
  ): Promise<{ cancelRequested: boolean; finishing: boolean } | null> {
    const kept = await this.prisma.orm.public.ResearchJob.where({
      id,
      leaseToken,
      status: ResearchJobStatus.RUNNING,
    }).updateAndCount({ leaseUntil });
    const job =
      kept === 1
        ? await this.prisma.orm.public.ResearchJob.where({ id })
            .select('cancelRequested', 'finishReason')
            .first()
        : null;
    return job === null
      ? null
      : { cancelRequested: job.cancelRequested, finishing: job.finishReason !== null };
  }

  /** Counters, sources and the cost row in one transaction. Null when the lease is lost. */
  async checkpoint(input: DeepJobCheckpoint): Promise<ResearchJob | null> {
    return this.prisma.transaction(async (tx) => {
      const fenced = await tx.orm.public.ResearchJob.where({
        id: input.jobId,
        leaseToken: input.leaseToken,
        status: ResearchJobStatus.RUNNING,
      }).updateAndCount((job, { fns }) => ({
        ...withoutNulDeep(this.checkpointData(input)),
        ...Object.fromEntries(
          Object.entries(input.add).map(([name, value]) => {
            const field = name as keyof typeof input.add;
            return DEEP_JOB_BIGINT_COUNTERS.has(field)
              ? [field, fns.add(job[field as DeepJobBigintCounter], BigInt(value))]
              : [
                  field,
                  fns.add(job[field as Exclude<DeepJobCounter, DeepJobBigintCounter>], value),
                ];
          }),
        ),
      }));
      if (fenced !== 1) {
        return null;
      }
      const providerRead = await this.writeSources(tx, input);
      const sourcesFound = (
        await tx.orm.public.ResearchJobSource.where({ jobId: input.jobId }).aggregate((agg) => ({
          total: agg.count(),
        }))
      ).total;
      const updated = await tx.orm.public.ResearchJob.where({ id: input.jobId }).updateFirst(
        (job, { fns }) => ({
          sourcesFound,
          // Read from the provider's own text: a page read, with no fetch and no page budget spent.
          ...(providerRead === 0
            ? {}
            : {
                pagesRead: fns.add(job.pagesRead, providerRead),
                pagesAttempted: fns.add(job.pagesAttempted, providerRead),
              }),
        }),
      );
      const job = requireRow(updated, 'ResearchJob');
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
    const released = await this.prisma.orm.public.ResearchJob.where({
      id,
      leaseToken,
      cancelRequested: false,
    }).updateAndCount((job, { fns }) => ({
      leaseToken: null,
      leaseUntil: null,
      nextRunAt,
      ...(failed ? { resumeCount: fns.add(job.resumeCount, 1) } : {}),
    }));
    return released === 1;
  }

  /** A clean shutdown gives every held job back, so a deploy does not count as a crash. */
  async releaseTokens(leaseTokens: string[]): Promise<void> {
    await this.prisma.orm.public.ResearchJob.where((job) =>
      job.leaseToken.in(leaseTokens),
    ).updateAndCount({ leaseToken: null, leaseUntil: null });
  }

  /** The job's end, its research run and its cost row. False when the lease is lost. */
  async finalize(final: DeepJobFinal): Promise<boolean> {
    return this.prisma.transaction(async (tx) => {
      const fenced = await tx.orm.public.ResearchJob.where({
        id: final.job.id,
        leaseToken: final.leaseToken,
      })
        .where((job) => job.status.in(RUNNABLE))
        .updateAndCount({
          status: final.status,
          stopReason: final.stopReason,
          finishedAt: final.now,
          leaseToken: null,
          leaseUntil: null,
          reservedMicroUsd: 0n,
        });
      if (fenced !== 1) {
        return false;
      }
      await this.closeRun(tx, final);
      return true;
    }, TX_OPTIONS);
  }

  /** The report of a finished job and what writing it cost. The job's result is not touched. */
  async saveReport(id: string, report: DeepJobReport, costMicroUsd: number): Promise<void> {
    await this.prisma.orm.public.ResearchJob.where({ id, deletedAt: null }).updateAndCount(
      (job, { fns }) => ({
        report: toInputJson(withoutNulDeep(report)),
        costMicroUsd: fns.add(job.costMicroUsd, BigInt(costMicroUsd)),
      }),
    );
  }

  /**
   * Gives finished jobs that have none their expiry date: their own days, else the platform number in force now, so a
   * later change of that number moves no date. 0 own days means never. One bounded, restartable step; returns how
   * many it dated.
   */
  async stampReportExpiry(platformDays: number, take: number): Promise<number> {
    const { affectedRows } = await this.prisma.execute(
      this.prisma.raw.sql`
        WITH due AS MATERIALIZED (
          SELECT "id" FROM "research_jobs"
          WHERE "reportExpiresAt" IS NULL AND "finishedAt" IS NOT NULL AND "deletedAt" IS NULL
            AND ("reportRetentionDays" IS NULL OR "reportRetentionDays" > 0)
          ORDER BY "finishedAt"
          LIMIT ${take}
          FOR UPDATE SKIP LOCKED
        )
        UPDATE "research_jobs" AS job
        SET "reportExpiresAt" = job."finishedAt" + make_interval(days => COALESCE(job."reportRetentionDays", ${platformDays}::int))
        FROM due
        WHERE job."id" = due."id"`
        .affectedCount()
        .build(),
    );
    return affectedRows;
  }

  /** Reports whose delete date falls in the window and whose owner was not told yet, the nearest date first. */
  async listExpiring(now: Date, until: Date, take: number): Promise<ResearchJob[]> {
    return this.prisma.orm.public.ResearchJob.where({
      expiryNoticeAt: null,
      deletedAt: null,
      removal: null,
    })
      .where((job) =>
        and(
          job.reportExpiresAt.gt(now),
          job.reportExpiresAt.lte(until),
          job.reportMarkdown.isNotNull(),
        ),
      )
      .where(knownPricePolicy())
      .orderBy((job) => job.reportExpiresAt.asc())
      .limit(take)
      .all();
  }

  async markExpiryNotice(id: string, at: Date): Promise<void> {
    await this.prisma.orm.public.ResearchJob.where({ id, expiryNoticeAt: null }).updateAndCount({
      expiryNoticeAt: at,
    });
  }

  /**
   * One bounded step of retention: settled jobs past their expiry date (one not dated yet and carrying no days of its
   * own: ended before the cutoff) lose their texts and sources and are hidden, oldest first. The row and its charges STAY: the money record outlives the report. A job still owed a
   * settlement is not touched. One transaction, so a crash leaves a job whole or emptied. Returns how many it emptied.
   */
  async emptyExpired(before: Date, now: Date, take: number): Promise<number> {
    return this.prisma.transaction(async (tx) => {
      // A row another removal already marked keeps its mark: the account erasure's decides when the row is deleted.
      const expired: ResearchJobCondition = (job) =>
        and(
          job.settledAt.isNotNull(),
          job.deletedAt.isNull(),
          job.removal.isNull(),
          or(
            job.reportExpiresAt.lte(now),
            and(
              job.reportExpiresAt.isNull(),
              job.reportRetentionDays.isNull(),
              job.finishedAt.lt(before),
            ),
          ),
        );
      const rows = await tx.orm.public.ResearchJob.where(expired)
        .select('id')
        .orderBy((job) => job.finishedAt.asc())
        .limit(take)
        .all();
      const ids = rows.map((row) => row.id);
      return ids.length === 0
        ? 0
        : this.hide(
            tx,
            (job) => and(job.id.in(ids), expired(job)),
            { deletedAt: now, removal: ResearchJobRemoval.RETENTION },
            ids,
          );
    }, TX_OPTIONS);
  }

  /**
   * One bounded step: jobs of a deleted account that were kept only until they were settled. They name a person who
   * is gone, so once settled the row goes too, with its charges; the platform's own cost row stays without a name.
   */
  async deleteSettledOfGoneAccounts(take: number): Promise<number> {
    return this.prisma.transaction(async (tx) => {
      const rows = await tx.orm.public.ResearchJob.where({ removal: ResearchJobRemoval.ACCOUNT })
        .where((job) => job.settledAt.isNotNull())
        .select('id')
        .limit(take)
        .all();
      const ids = rows.map((row) => row.id);
      if (ids.length === 0) {
        return 0;
      }
      await tx.orm.public.ResearchJobCharge.where((charge) =>
        charge.jobId.in(ids),
      ).deleteAndCount();
      return tx.orm.public.ResearchJob.where((job) => job.id.in(ids)).deleteAndCount();
    }, TX_OPTIONS);
  }

  /** How many `research_sources` rows this run already has in this chat. */
  async countAttached(runId: string, userId: string, threadId: string): Promise<number> {
    return this.prisma.orm.public.ResearchSource.where({ runId, userId, threadId })
      .aggregate((agg) => ({ total: agg.count() }))
      .then(({ total }) => total);
  }

  async setThread(id: string, userId: string, threadId: string): Promise<void> {
    await this.prisma.orm.public.ResearchJob.where({ id, userId, deletedAt: null }).updateAndCount({
      threadId,
    });
  }

  async adminUsage(dayStart: Date, monthStart: Date): Promise<DeepJobAdminUsage> {
    const [activeJobs, queuedJobs, jobsToday, spent] = await Promise.all([
      this.prisma.orm.public.ResearchJob.where({ status: ResearchJobStatus.RUNNING })
        .aggregate((agg) => ({ total: agg.count() }))
        .then(({ total }) => total),
      this.prisma.orm.public.ResearchJob.where({ status: ResearchJobStatus.QUEUED })
        .aggregate((agg) => ({ total: agg.count() }))
        .then(({ total }) => total),
      this.prisma.orm.public.ResearchJob.where((job) =>
        and(job.createdAt.gte(dayStart), countedJob(job)),
      )
        .aggregate((agg) => ({ total: agg.count() }))
        .then(({ total }) => total),
      this.prisma.orm.public.ResearchJob.where((job) => job.createdAt.gte(monthStart)).aggregate(
        (agg) => ({ sumCostMicroUsd: agg.sumBigInt('costMicroUsd') }),
      ),
    ]);
    return {
      activeJobs,
      queuedJobs,
      jobsToday,
      monthCostMicroUsd: Number(spent.sumCostMicroUsd ?? 0n),
    };
  }

  /**
   * Empties and hides the jobs `where` still matches, keeps the fact of a report, drops the sources of `ids` and
   * wipes the texts of their research runs.
   */
  private async hide(
    tx: PrismaSession,
    where: ResearchJobCondition,
    stamp: { deletedAt: Date; removal: ResearchJobRemoval },
    ids: string[],
  ): Promise<number> {
    const hidden = await tx.orm.public.ResearchJob.where(where).updateAndCount({
      ...REMOVED_JOB_TEXTS,
      ...stamp,
    });
    if (hidden > 0) {
      // Only rows hidden here or earlier: a job another request just changed keeps its report and sources.
      const gone: ResearchJobCondition = (job) => and(job.id.in(ids), job.deletedAt.isNotNull());
      await tx.orm.public.ResearchJob.where(gone)
        .where(writtenReport())
        .updateAndCount(REMOVED_REPORT);
      await stripPlanStates(tx, gone);
      await tx.orm.public.ResearchJobSource.where((source) =>
        source.job.some(gone),
      ).deleteAndCount();
      await tx.orm.public.ResearchReportRevision.where((revision) =>
        revision.job.some(gone),
      ).deleteAndCount();
      await tx.orm.public.ResearchReportTranslation.where((translation) =>
        translation.job.some(gone),
      ).deleteAndCount();
      const runs = await tx.orm.public.ResearchJob.where(gone).select('runId').all();
      await tx.orm.public.ResearchRun.where((run) =>
        run.id.in(runs.map((found) => found.runId)),
      ).updateAndCount({ intent: '', bundle: {}, errorMessage: null });
    }
    return hidden;
  }

  private async usageOf(tx: PrismaSession, window: DeepJobUsageWindow): Promise<DeepJobUsage> {
    const { userId, dayStart, monthStart } = window;
    const userActive = (
      await tx.orm.public.ResearchJob.where({ userId })
        .where((job) => job.status.in(ACTIVE))
        .aggregate((agg) => ({ total: agg.count() }))
    ).total;
    const queued = (
      await tx.orm.public.ResearchJob.where({ status: ResearchJobStatus.QUEUED }).aggregate(
        (agg) => ({ total: agg.count() }),
      )
    ).total;
    const queuedFree = (
      await tx.orm.public.ResearchJob.where({ status: ResearchJobStatus.QUEUED })
        .where((job) =>
          or(
            job.openTier.eq(true),
            job.planSlug.eq(PLAN_SLUG_FREE),
            and(job.planSlug.isNull(), job.startedByAdmin.eq(false)),
          ),
        )
        .aggregate((agg) => ({ total: agg.count() }))
    ).total;
    const jobsToday = (
      await tx.orm.public.ResearchJob.where((job) =>
        and(job.createdAt.gte(dayStart), countedJob(job)),
      ).aggregate((agg) => ({ total: agg.count() }))
    ).total;
    const userStartsToday = (
      await tx.orm.public.ResearchJob.where({ userId })
        .where((job) => job.createdAt.gte(dayStart))
        .aggregate((agg) => ({ total: agg.count() }))
    ).total;
    return {
      userActive,
      queued,
      queuedFree,
      jobsToday,
      userStartsToday,
      platformCommittedMicroUsd: await platformCommittedOf(tx, monthStart),
      userMonthSpentMicroUsd: await this.userSpentOf(tx, userId, monthStart),
    };
  }

  private async userSpentOf(tx: PrismaSession, userId: string, monthStart: Date): Promise<number> {
    const spent = await tx.orm.public.ResearchCostEntry.where({ userId })
      .where((entry) => entry.startedAt.gte(monthStart))
      .aggregate((agg) => ({
        sumCostMicroUsd: agg.sumBigInt('costMicroUsd'),
        sumHeldMicroUsd: agg.sumBigInt('heldMicroUsd'),
      }));
    return Number(spent.sumCostMicroUsd ?? 0n) + Number(spent.sumHeldMicroUsd ?? 0n);
  }

  private async create(tx: PrismaSession, input: DeepJobOpenInput): Promise<ResearchJob> {
    const run = await tx.orm.public.ResearchRun.create({
      userId: input.userId,
      workflow: ResearchWorkflowKind.SEARCH_THEN_FETCH,
      intent: withoutNul(input.topic),
      status: ResearchRunStatus.RUNNING,
      threadId: input.threadId,
    });
    const job = await tx.orm.public.ResearchJob.create(withoutNulDeep(this.jobData(run.id, input)));
    await tx.orm.public.ResearchCostEntry.create({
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
    });
    return job;
  }

  private jobData(runId: string, input: DeepJobOpenInput): ResearchJobCreateInput {
    const { caps } = input;
    return {
      userId: input.userId,
      runId,
      threadId: input.threadId,
      topic: input.topic,
      questions: input.questions,
      origin: input.origin,
      requestKey: input.requestKey,
      stage: DEEP_JOB_ADMITTING_STAGE,
      focus: input.focus,
      language: input.language,
      reportProvider: input.reportProvider,
      reportModel: input.reportModel,
      chatUserMessageId: input.chatUserMessageId,
      chatAssistantMessageId: input.chatAssistantMessageId,
      planSlug: input.planSlug,
      openTier: input.openTier,
      startedByAdmin: input.startedByAdmin,
      maxQueries: caps.maxQueries,
      maxPages: caps.maxPages,
      maxMinutes: caps.maxMinutes,
      maxCostMicroUsd: caps.maxCostMicroUsd === null ? null : BigInt(caps.maxCostMicroUsd),
      reservedMicroUsd: BigInt(input.reserveMicroUsd),
      planState: toInputJson(input.planState),
      // Never due until auth-service has said yes; `activate` sets the real start.
      nextRunAt: DEEP_JOB_NOT_YET_DUE,
      expiresAt: input.expiresAt,
      createdAt: input.now,
    };
  }

  /** The plain values of a checkpoint; the counters are added in the write itself. */
  private checkpointData(input: DeepJobCheckpoint): ResearchJobUpdateInput {
    return {
      leaseUntil: input.leaseUntil,
      ...(input.planState === undefined ? {} : { planState: toInputJson(input.planState) }),
      ...(input.consecutiveFailures === undefined
        ? {}
        : { consecutiveFailures: input.consecutiveFailures }),
      ...(input.progressed === true ? { resumeCount: 0 } : {}),
    };
  }

  /** Writes the round's sources and page results; returns how many pages the provider's text newly read. */
  private async writeSources(tx: PrismaSession, input: DeepJobCheckpoint): Promise<number> {
    const { jobId } = input;
    let providerRead = 0;
    for (const hit of input.hits ?? []) {
      // Insert, else add the score in one statement: a plain upsert cannot add to the stored value.
      const inserted = await tx.orm.public.ResearchJobSource.createAndCount(
        [withoutNulDeep({ ...sourceColumnsOf(hit), jobId })],
        { onConflict: 'skip' },
      );
      if (inserted === 0) {
        await tx.orm.public.ResearchJobSource.where({
          jobId,
          canonicalKey: hit.canonicalKey,
        }).updateAndCount((source, { fns }) => ({ score: fns.add(source.score, hit.score) }));
      }
      if (hit.providerRead === true && hit.providerText !== undefined) {
        // Only a page nobody tried yet, so a later query finding it again never counts it twice.
        const read = await tx.orm.public.ResearchJobSource.where({
          jobId,
          canonicalKey: hit.canonicalKey,
          fetched: false,
          fetchTried: false,
        }).updateAndCount(
          withoutNulDeep({
            fetched: true,
            fetchTried: true,
            readRoute: ResearchReadRoute.VENDOR,
            contentHash: contentHashOf(hit.providerText),
            snippet: hit.providerText,
          }),
        );
        providerRead += read;
      }
    }
    if ((input.triedSourceIds?.length ?? 0) > 0) {
      await tx.orm.public.ResearchJobSource.where({ jobId })
        .where((source) => source.id.in([...(input.triedSourceIds ?? [])]))
        .updateAndCount({ fetchTried: true });
    }
    if ((input.untriedSourceIds?.length ?? 0) > 0) {
      await tx.orm.public.ResearchJobSource.where({ jobId })
        .where((source) => source.id.in([...(input.untriedSourceIds ?? [])]))
        .updateAndCount({ fetchTried: false });
    }
    for (const { id, failureCode } of input.failedPages ?? []) {
      await tx.orm.public.ResearchJobSource.where({ jobId, id }).updateAndCount({ failureCode });
    }
    for (const { id, title, ...page } of input.readPages ?? []) {
      // A page without a title of its own keeps the one its search result had.
      await tx.orm.public.ResearchJobSource.where({ jobId, id }).updateAndCount(
        withoutNulDeep({ ...page, ...(title === null ? {} : { title }), fetched: true }),
      );
    }
    return providerRead;
  }

  /** The cost row follows the job, so the admin report and money budgets see it while it runs. */
  private async writeLedger(tx: PrismaSession, job: ResearchJob): Promise<void> {
    const held = job.reservedMicroUsd - job.costMicroUsd;
    await tx.orm.public.ResearchCostEntry.where({
      ledgerKey: runLedgerKey(job.runId),
    }).updateAndCount({
      searchCalls: job.searchCalls,
      platformCalls: job.platformCalls,
      pageFetches: job.pageFetches,
      costMicroUsd: job.costMicroUsd,
      heldMicroUsd: held > 0n ? held : 0n,
    });
  }

  private async closeRun(tx: PrismaSession, final: DeepJobFinal): Promise<void> {
    const completed = final.bundle !== null;
    // Read under the job's row lock: a call booked since the worker read its copy is in here, later ones add to it.
    const { costMicroUsd } = requireRow(
      await tx.orm.public.ResearchJob.where({ id: final.job.id }).select('costMicroUsd').first(),
      'ResearchJob',
    );
    await tx.orm.public.ResearchRun.where({ id: final.job.runId }).updateAndCount({
      status: completed ? ResearchRunStatus.COMPLETED : ResearchRunStatus.FAILED,
      completedAt: final.now,
      errorMessage: final.errorMessage,
      ...(final.bundle === null ? {} : { bundle: toInputJson(withoutNulDeep(final.bundle)) }),
    });
    await tx.orm.public.ResearchCostEntry.where({
      ledgerKey: runLedgerKey(final.job.runId),
    }).updateAndCount({
      status: completed ? ResearchCostStatus.COMPLETED : ResearchCostStatus.FAILED,
      searchCalls: final.job.searchCalls,
      platformCalls: final.job.platformCalls,
      pageFetches: final.job.pageFetches,
      costMicroUsd,
      heldMicroUsd: 0n,
      completedAt: final.now,
    });
  }
}
