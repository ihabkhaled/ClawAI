import { requireRow } from '@claw/shared-utilities';
import { and } from '@prisma/orm-postgres/orm-client';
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
  type HighlightWorkUnitUpdateInput,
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
  HighlightUnitFields,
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
    return this.prisma.orm.public.HighlightJob.where({ id: jobId }).include('models').first();
  }

  async listStageRuns(jobId: string): Promise<HighlightStageRunRow[]> {
    return this.prisma.orm.public.HighlightStageRun.where({ jobId }).all();
  }

  async listUnits(jobId: string, stage: HighlightStage): Promise<HighlightUnitRow[]> {
    return this.prisma.orm.public.HighlightWorkUnit.where(this.stageKey(jobId, stage))
      .orderBy([
        (unit) => unit.phase.asc(),
        (unit) => unit.createdAt.asc(),
        (unit) => unit.unitKey.asc(),
      ])
      .all();
  }

  /** The named reasons a job failed (ADR-305), read inside the transaction that ends it. Never throws a value away unread. */
  async failureReasons(tx: FencedTx, jobId: string): Promise<HighlightStoredFailureReason[]> {
    const stages = await tx.orm.public.HighlightStageRun.where({
      jobId,
      status: StoredStageStatus.FAILED,
    })
      .select('stage', 'errorCode')
      .all();
    if (stages.length === 0) return [];
    // One statement at a time on a transaction.
    const units = await tx.orm.public.HighlightWorkUnit.where({
      jobId,
      status: HighlightWorkUnitStatus.FAILED,
    })
      .where((unit) => unit.stage.in(stages.map((run) => run.stage)))
      .select('stage', 'unitKey', 'errorCode')
      .all();
    const picks = await tx.orm.public.HighlightJobModel.where({ jobId })
      .select('position', 'provider', 'model')
      .all();
    return buildHighlightFailureReasons(stages, units, picks);
  }

  countReadyClips(tx: FencedTx, jobId: string): Promise<number> {
    return tx.orm.public.HighlightClip.where({ jobId, status: HighlightClipStatus.READY })
      .aggregate((agg) => ({ total: agg.count() }))
      .then(({ total }) => total);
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
    await tx.orm.public.HighlightWorkUnit.createAndCount(
      specs.map((spec, index) => ({
        ...key,
        createdAt: new Date(plannedAt + index),
        unitKey: spec.unitKey,
        phase: spec.phase,
        input: spec.input ?? {},
      })),
      { onConflict: 'skip' },
    );
  }

  /** Marks the stage running and makes it the job's current stage. Its error code is left alone. */
  async startStage(tx: FencedTx, jobId: string, stage: HighlightStage): Promise<void> {
    const key = this.stageKey(jobId, stage);
    const run = await tx.orm.public.HighlightStageRun.where(key).first();
    const data = { status: StoredStageStatus.RUNNING, finishedAt: null };
    await tx.orm.public.HighlightStageRun.upsert({
      create: { ...key, ...data, startedAt: new Date() },
      update: { ...data, startedAt: run?.startedAt ?? new Date() },
      conflictOn: ['jobId', 'stage'],
    });
    requireRow(
      await tx.orm.public.HighlightJob.where({ id: jobId }).updateFirst({
        currentStage: key.stage,
      }),
      'HighlightJob',
    );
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
    await tx.orm.public.HighlightStageRun.upsert({
      create: { ...key, ...data },
      update: data,
      conflictOn: ['jobId', 'stage'],
    });
  }

  findStageRun(
    tx: FencedTx,
    jobId: string,
    stage: HighlightStage,
  ): Promise<HighlightStageRunRow | null> {
    return tx.orm.public.HighlightStageRun.where(this.stageKey(jobId, stage)).first();
  }

  /** PENDING to RUNNING, counting the attempt. Null when the unit is no longer pending. */
  async startUnit(tx: FencedTx, unitId: string): Promise<HighlightUnitRow | null> {
    const started = await tx.orm.public.HighlightWorkUnit.where({
      id: unitId,
      status: HighlightWorkUnitStatus.PENDING,
    }).updateAndCount((unit, { fns }) => ({
      status: HighlightWorkUnitStatus.RUNNING,
      attempts: fns.add(unit.attempts, 1),
      nextAttemptAt: null,
    }));
    return started === 0 ? null : tx.orm.public.HighlightWorkUnit.where({ id: unitId }).first();
  }

  /** A null `result` is stored as JSON null. `giveBackAttempt` takes the attempt off the count. */
  async updateUnit(
    tx: FencedTx,
    unitId: string,
    data: HighlightWorkUnitUpdateInput,
    giveBackAttempt = false,
  ): Promise<void> {
    requireRow(
      await tx.orm.public.HighlightWorkUnit.where({ id: unitId }).updateFirst((unit, { fns }) => ({
        ...data,
        ...(data.result === null ? { result: fns.raw`'null'::jsonb`.returns('pg/jsonb@1') } : {}),
        ...(giveBackAttempt ? { attempts: fns.subtract(unit.attempts, 1) } : {}),
      })),
      'HighlightWorkUnit',
    );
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
    await tx.orm.public.HighlightWorkUnit.where(key).updateAndCount({
      status: HighlightWorkUnitStatus.PENDING,
      attempts: 0,
      nextAttemptAt: null,
      errorCode: null,
      result: null,
    });
    requireRow(
      await tx.orm.public.HighlightStageRun.where(key).updateFirst({
        status: StoredStageStatus.PENDING,
        unitsDone: 0,
        errorCode: mark,
        finishedAt: null,
      }),
      'HighlightStageRun',
    );
  }

  /** Units that stopped without ending (a worker that died): back to pending. */
  async resetRunningUnits(tx: FencedTx, jobId: string): Promise<void> {
    await tx.orm.public.HighlightWorkUnit.where({
      jobId,
      status: HighlightWorkUnitStatus.RUNNING,
    }).updateAndCount({ status: HighlightWorkUnitStatus.PENDING });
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
    const conditions = [
      (unit: HighlightUnitFields) => unit.attempts.gte(HIGHLIGHT_MAX_UNIT_OUTAGE_ATTEMPTS),
      (unit: HighlightUnitFields) =>
        and(unit.attempts.gte(HIGHLIGHT_MAX_UNIT_ATTEMPTS), unit.errorCode.isNull()),
      // `notIn` never matches a null, hence the line above.
      (unit: HighlightUnitFields) =>
        and(
          unit.attempts.gte(HIGHLIGHT_MAX_UNIT_ATTEMPTS),
          unit.errorCode.notIn([...HIGHLIGHT_OUTAGE_ERROR_CODES]),
        ),
    ];
    for (const condition of conditions) {
      await tx.orm.public.HighlightWorkUnit.where(running)
        .where(condition)
        .updateAndCount({ status: HighlightWorkUnitStatus.FAILED, errorCode });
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
    const { total: unitsTotal } = await tx.orm.public.HighlightWorkUnit.where(key).aggregate(
      (agg) => ({ total: agg.count() }),
    );
    const { total: unitsDone } = await tx.orm.public.HighlightWorkUnit.where(key)
      .where((unit) =>
        unit.status.in([HighlightWorkUnitStatus.DONE, HighlightWorkUnitStatus.FAILED]),
      )
      .aggregate((agg) => ({ total: agg.count() }));
    await tx.orm.public.HighlightStageRun.where(key).updateAndCount({ unitsTotal, unitsDone });
    const runs = await tx.orm.public.HighlightStageRun.where({ jobId }).all();
    const job = await tx.orm.public.HighlightJob.where({ id: jobId })
      .select('progressPercent')
      .first();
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
    requireRow(
      await tx.orm.public.HighlightJob.where({ id: jobId }).updateFirst({ progressPercent }),
      'HighlightJob',
    );
    return { stage, status, unitsDone, unitsTotal, progressPercent, fraction: null };
  }

  private stageKey(jobId: string, stage: HighlightStage): { jobId: string; stage: StoredStage } {
    return { jobId, stage: asEnum(StoredStage, stage) };
  }
}
