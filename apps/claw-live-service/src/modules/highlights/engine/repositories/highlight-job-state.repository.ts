import {
  type HighlightErrorCode,
  HighlightStage,
  type HighlightStageProgressData,
  HighlightStageStatus,
} from '@claw/shared-types';
import { Injectable } from '@nestjs/common';

import {
  HighlightClipStatus,
  HighlightWorkUnitStatus,
  Prisma,
  HighlightStage as StoredStage,
  HighlightStageStatus as StoredStageStatus,
} from '../../../../generated/prisma';
import { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import {
  HIGHLIGHT_MAX_UNIT_ATTEMPTS,
  HIGHLIGHT_MAX_UNIT_OUTAGE_ATTEMPTS,
  HIGHLIGHT_OUTAGE_ERROR_CODES,
} from '../../contracts/constants/highlight-engine.constants';
import type { FencedTx, UnitSpec } from '../../contracts/types/highlight-stage.types';
import { toEnumMember } from '../../contracts/utilities/highlight-enum.utility';
import type {
  HighlightJobRow,
  HighlightStageRunRow,
  HighlightUnitRow,
} from '../types/highlight-engine.types';
import type { HighlightStoredFailureReason } from '../../contracts/schemas/highlight-failure-reasons.schema';
import { buildHighlightFailureReasons } from '../utilities/highlight-failure-reasons.utility';
import { highlightProgressPercent } from '../utilities/highlight-progress.utility';
import { asEnum } from '../utilities/highlight-stored-enum.utility';

/**
 * Jobs, stage runs and work units as the engine reads and writes them. Every write takes the
 * transaction of a fenced write, so no method here can change a job on its own.
 */
@Injectable()
export class HighlightJobStateRepository {
  constructor(private readonly prisma: PrismaService) {}

  findJob(jobId: string): Promise<HighlightJobRow | null> {
    return this.prisma.highlightJob.findUnique({ where: { id: jobId }, include: { models: true } });
  }

  listStageRuns(jobId: string): Promise<HighlightStageRunRow[]> {
    return this.prisma.highlightStageRun.findMany({ where: { jobId } });
  }

  listUnits(jobId: string, stage: HighlightStage): Promise<HighlightUnitRow[]> {
    return this.prisma.highlightWorkUnit.findMany({
      where: this.stageKey(jobId, stage),
      orderBy: [{ phase: 'asc' }, { createdAt: 'asc' }, { unitKey: 'asc' }],
    });
  }

  /** The named reasons a job failed (ADR-305), read inside the transaction that ends it. Never throws a value away unread. */
  async failureReasons(tx: FencedTx, jobId: string): Promise<HighlightStoredFailureReason[]> {
    const stages = await tx.highlightStageRun.findMany({
      where: { jobId, status: StoredStageStatus.FAILED },
      select: { stage: true, errorCode: true },
    });
    if (stages.length === 0) return [];
    const [units, picks] = await Promise.all([
      tx.highlightWorkUnit.findMany({
        where: {
          jobId,
          status: HighlightWorkUnitStatus.FAILED,
          stage: { in: stages.map((run) => run.stage) },
        },
        select: { stage: true, unitKey: true, errorCode: true },
      }),
      tx.highlightJobModel.findMany({
        where: { jobId },
        select: { position: true, provider: true, model: true },
      }),
    ]);
    return buildHighlightFailureReasons(stages, units, picks);
  }

  countReadyClips(tx: FencedTx, jobId: string): Promise<number> {
    return tx.highlightClip.count({ where: { jobId, status: HighlightClipStatus.READY } });
  }

  /** Creates the planned units that do not exist yet; an existing unit is never touched. */
  async insertUnits(
    tx: FencedTx,
    jobId: string,
    stage: HighlightStage,
    specs: readonly UnitSpec[],
  ): Promise<void> {
    const key = this.stageKey(jobId, stage);
    // One millisecond apart, so a wave runs in the order the handler planned it: one statement
    // would otherwise give every row the same time and run `unit:10` before `unit:2`.
    const plannedAt = Date.now();
    await tx.highlightWorkUnit.createMany({
      data: specs.map((spec, index) => ({
        ...key,
        createdAt: new Date(plannedAt + index),
        unitKey: spec.unitKey,
        phase: spec.phase,
        input: spec.input ?? {},
      })),
      skipDuplicates: true,
    });
  }

  /** Marks the stage running and makes it the job's current stage. Its error code is left alone. */
  async startStage(tx: FencedTx, jobId: string, stage: HighlightStage): Promise<void> {
    const key = this.stageKey(jobId, stage);
    const run = await tx.highlightStageRun.findUnique({ where: { jobId_stage: key } });
    const data = { status: StoredStageStatus.RUNNING, finishedAt: null };
    await tx.highlightStageRun.upsert({
      where: { jobId_stage: key },
      create: { ...key, ...data, startedAt: new Date() },
      update: { ...data, startedAt: run?.startedAt ?? new Date() },
    });
    await tx.highlightJob.update({ where: { id: jobId }, data: { currentStage: key.stage } });
  }

  async finishStage(
    tx: FencedTx,
    jobId: string,
    stage: HighlightStage,
    result: { status: HighlightStageStatus; errorCode: HighlightErrorCode | null },
  ): Promise<void> {
    const key = this.stageKey(jobId, stage);
    const data = {
      status: asEnum(StoredStageStatus, result.status),
      errorCode: result.errorCode,
      finishedAt: new Date(),
    };
    await tx.highlightStageRun.upsert({
      where: { jobId_stage: key },
      create: { ...key, ...data },
      update: data,
    });
  }

  findStageRun(
    tx: FencedTx,
    jobId: string,
    stage: HighlightStage,
  ): Promise<HighlightStageRunRow | null> {
    return tx.highlightStageRun.findUnique({
      where: { jobId_stage: this.stageKey(jobId, stage) },
    });
  }

  /** PENDING to RUNNING, counting the attempt. Null when the unit is no longer pending. */
  async startUnit(tx: FencedTx, unitId: string): Promise<HighlightUnitRow | null> {
    const started = await tx.highlightWorkUnit.updateMany({
      where: { id: unitId, status: HighlightWorkUnitStatus.PENDING },
      data: {
        status: HighlightWorkUnitStatus.RUNNING,
        attempts: { increment: 1 },
        nextAttemptAt: null,
      },
    });
    return started.count === 0 ? null : tx.highlightWorkUnit.findUnique({ where: { id: unitId } });
  }

  async updateUnit(
    tx: FencedTx,
    unitId: string,
    data: Prisma.HighlightWorkUnitUpdateInput,
  ): Promise<void> {
    await tx.highlightWorkUnit.update({ where: { id: unitId }, data });
  }

  /**
   * Sends a finished stage back to PENDING so it rebuilds its files. `mark` stays in the stage
   * run's error code: it is how the engine knows the one rewind was used.
   */
  async rewindStage(
    tx: FencedTx,
    jobId: string,
    stage: HighlightStage,
    mark: HighlightErrorCode,
  ): Promise<void> {
    const key = this.stageKey(jobId, stage);
    await tx.highlightWorkUnit.updateMany({
      where: key,
      data: {
        status: HighlightWorkUnitStatus.PENDING,
        attempts: 0,
        nextAttemptAt: null,
        errorCode: null,
        result: Prisma.DbNull,
      },
    });
    await tx.highlightStageRun.update({
      where: { jobId_stage: key },
      data: {
        status: StoredStageStatus.PENDING,
        unitsDone: 0,
        errorCode: mark,
        finishedAt: null,
      },
    });
  }

  /** Units that stopped without ending (a worker that died): back to pending. */
  async resetRunningUnits(tx: FencedTx, jobId: string): Promise<void> {
    await tx.highlightWorkUnit.updateMany({
      where: { jobId, status: HighlightWorkUnitStatus.RUNNING },
      data: { status: HighlightWorkUnitStatus.PENDING },
    });
  }

  /**
   * Units found running with every attempt used: whatever they did took the worker down. A unit
   * whose latest failure was an outage may have used more (ADR-250).
   */
  async failExhaustedUnits(
    tx: FencedTx,
    jobId: string,
    errorCode: HighlightErrorCode,
  ): Promise<void> {
    const running = { jobId, status: HighlightWorkUnitStatus.RUNNING };
    const ordinary = { ...running, attempts: { gte: HIGHLIGHT_MAX_UNIT_ATTEMPTS } };
    for (const where of [
      { ...running, attempts: { gte: HIGHLIGHT_MAX_UNIT_OUTAGE_ATTEMPTS } },
      { ...ordinary, errorCode: null },
      // `notIn` never matches a null, hence the line above.
      { ...ordinary, errorCode: { notIn: [...HIGHLIGHT_OUTAGE_ERROR_CODES] } },
    ]) {
      await tx.highlightWorkUnit.updateMany({
        where,
        data: { status: HighlightWorkUnitStatus.FAILED, errorCode },
      });
    }
  }

  /**
   * Recounts the stage, stores the counts and the job's percentage (which never goes down) and
   * returns what a `stage.progress` frame says.
   */
  async refreshProgress(
    tx: FencedTx,
    jobId: string,
    stage: HighlightStage,
  ): Promise<HighlightStageProgressData> {
    const key = this.stageKey(jobId, stage);
    const unitsTotal = await tx.highlightWorkUnit.count({ where: key });
    const unitsDone = await tx.highlightWorkUnit.count({
      where: {
        ...key,
        status: { in: [HighlightWorkUnitStatus.DONE, HighlightWorkUnitStatus.FAILED] },
      },
    });
    await tx.highlightStageRun.updateMany({ where: key, data: { unitsTotal, unitsDone } });
    const runs = await tx.highlightStageRun.findMany({ where: { jobId } });
    const job = await tx.highlightJob.findUnique({
      where: { id: jobId },
      select: { progressPercent: true },
    });
    const stored = runs.find((run) => run.stage === key.stage)?.status;
    const status = asEnum(HighlightStageStatus, stored ?? StoredStageStatus.PENDING);
    const open = status === HighlightStageStatus.RUNNING || status === HighlightStageStatus.PENDING;
    const progressPercent = highlightProgressPercent({
      previous: job?.progressPercent ?? 0,
      stages: runs.flatMap((run) => {
        const member = toEnumMember(HighlightStage, run.stage);
        const finished =
          run.status !== StoredStageStatus.RUNNING && run.status !== StoredStageStatus.PENDING;
        return member === null ? [] : [{ stage: member, finished }];
      }),
      current: open ? { stage, unitsDone, unitsTotal } : null,
    });
    await tx.highlightJob.update({ where: { id: jobId }, data: { progressPercent } });
    return { stage, status, unitsDone, unitsTotal, progressPercent, fraction: null };
  }

  private stageKey(jobId: string, stage: HighlightStage): { jobId: string; stage: StoredStage } {
    return { jobId, stage: asEnum(StoredStage, stage) };
  }
}
