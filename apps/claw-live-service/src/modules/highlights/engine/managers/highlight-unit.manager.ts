import {
  HighlightErrorCode,
  type HighlightPauseReason,
  type HighlightStage,
  type HighlightStageProgressData,
} from '@claw/shared-types';
import { Injectable, Logger } from '@nestjs/common';

import {
  HighlightJobStatus,
  HighlightStageStatus,
  HighlightWorkUnitStatus,
  Prisma,
} from '../../../../generated/prisma';
import { HIGHLIGHT_PROGRESS_MIN_INTERVAL_MS } from '../../contracts/constants/highlight-engine.constants';
import { HIGHLIGHT_STAGE_ORDER } from '../../contracts/constants/highlight-stage.constants';
import { HighlightUnitOutcomeKind } from '../../contracts/enums/highlight-unit-outcome-kind.enum';
import { HighlightLeaseLostError } from '../../contracts/errors/highlight-lease-lost.error';
import type {
  StageContext,
  UnitDoneOutcome,
  UnitFailOutcome,
  UnitOutcome,
  WorkUnit,
} from '../../contracts/types/highlight-stage.types';
import { highlightUnitAttemptLimit } from '../../contracts/utilities/highlight-attempt-limit.utility';
import { HIGHLIGHT_DEGRADED_UNIT_MARK } from '../constants/highlight-engine-runtime.constants';
import { HighlightAbortReason } from '../enums/highlight-abort-reason.enum';
import { HighlightJobStateRepository } from '../repositories/highlight-job-state.repository';
import { HighlightEngineNotifierService } from '../services/highlight-engine-notifier.service';
import { HighlightFencedWriterService } from '../services/highlight-fenced-writer.service';
import type {
  HighlightUnitRow,
  HighlightUnitSettlement,
  HighlightWaveRequest,
} from '../types/highlight-engine.types';
import { highlightBackoffMs } from '../utilities/highlight-backoff.utility';
import { describeSafeError } from '../utilities/highlight-safe-error.utility';
import { highlightThrownRetryCode } from '../utilities/highlight-thrown-code.utility';
import { toWorkUnit } from '../utilities/highlight-unit.utility';

/**
 * Runs one unit: marks it running (counting the attempt), calls the handler and commits what came
 * of it. A DONE unit's results and its DONE mark commit in one fenced transaction. Nothing is
 * written once the lease is lost, and an unfinished outcome of an aborted unit is dropped: handing
 * the job back returns the unit to pending.
 */
@Injectable()
export class HighlightUnitManager {
  private readonly logger = new Logger(HighlightUnitManager.name);

  constructor(
    private readonly writer: HighlightFencedWriterService,
    private readonly state: HighlightJobStateRepository,
    private readonly notifier: HighlightEngineNotifierService,
  ) {}

  /**
   * `onPause` is called as soon as the handler asks to pause, before anything is written, so the
   * wave starts no further (paid) unit meanwhile.
   */
  async run(
    request: HighlightWaveRequest,
    row: HighlightUnitRow,
    onPause: (reason: HighlightPauseReason) => void,
  ): Promise<HighlightUnitSettlement> {
    const { session, handler } = request;
    const { lease, keeper } = session;
    const ctx: StageContext = {
      lease,
      job: request.job,
      policy: session.policy,
      plan: session.plan,
    };
    try {
      const started = await this.writer.bookkeep(
        lease,
        [HighlightJobStatus.RUNNING],
        async (tx) => {
          const unit = await this.state.startUnit(tx, row.id);
          if (unit === null) return null;
          const progress = await this.state.refreshProgress(tx, lease.jobId, handler.stage);
          return { unit, progress };
        },
      );
      if (started === null) return {};
      const unit = toWorkUnit(started.unit, handler.stage);
      const outcome = await this.execute(request, ctx, unit, started.progress);
      if (keeper.reason === HighlightAbortReason.LEASE_LOST) return {};
      if (keeper.signal.aborted && outcome.kind !== HighlightUnitOutcomeKind.DONE) return {};
      if (outcome.kind === HighlightUnitOutcomeKind.PAUSE) onPause(outcome.reason);
      return await this.settle(request, ctx, unit, outcome);
    } catch (error: unknown) {
      if (!(error instanceof HighlightLeaseLostError)) throw error;
      keeper.abort(HighlightAbortReason.LEASE_LOST);
      return {};
    }
  }

  /** The handler's outcome. A throw is a transient failure of this unit, bounded by attempts. */
  private async execute(
    request: HighlightWaveRequest,
    ctx: StageContext,
    unit: WorkUnit,
    progress: HighlightStageProgressData,
  ): Promise<UnitOutcome> {
    const { signal } = request.session.keeper;
    let sentAt = 0;
    const report = (fraction: number): void => {
      const now = Date.now();
      if (signal.aborted || !Number.isFinite(fraction)) return;
      if (now - sentAt < HIGHLIGHT_PROGRESS_MIN_INTERVAL_MS) return;
      sentAt = now;
      this.notifier.stage(ctx.job.id, {
        ...progress,
        fraction: Math.min(1, Math.max(0, fraction)),
      });
    };
    try {
      return await request.handler.runUnit(ctx, unit, signal, report);
    } catch (error: unknown) {
      if (error instanceof HighlightLeaseLostError) throw error;
      if (!signal.aborted) this.warn(ctx.job.id, unit, error);
      return {
        kind: HighlightUnitOutcomeKind.RETRY,
        errorCode: highlightThrownRetryCode(error),
      };
    }
  }

  private async settle(
    request: HighlightWaveRequest,
    ctx: StageContext,
    unit: WorkUnit,
    outcome: UnitOutcome,
  ): Promise<HighlightUnitSettlement> {
    switch (outcome.kind) {
      case HighlightUnitOutcomeKind.DONE: {
        await this.done(request, ctx, unit, outcome);
        return {};
      }
      case HighlightUnitOutcomeKind.RETRY: {
        await this.retry(ctx, unit, outcome.errorCode);
        return {};
      }
      case HighlightUnitOutcomeKind.FAIL: {
        return this.fail(ctx, unit, outcome);
      }
      case HighlightUnitOutcomeKind.PAUSE: {
        // A pause is not an attempt: the unit waits for the user.
        await this.write(ctx, unit, {
          status: HighlightWorkUnitStatus.PENDING,
          attempts: { decrement: 1 },
        });
        return {};
      }
    }
  }

  private async done(
    request: HighlightWaveRequest,
    ctx: StageContext,
    unit: WorkUnit,
    outcome: UnitDoneOutcome,
  ): Promise<void> {
    try {
      await this.write(
        ctx,
        unit,
        {
          status: HighlightWorkUnitStatus.DONE,
          result: outcome.result ?? Prisma.JsonNull,
          errorCode: outcome.degraded === true ? HIGHLIGHT_DEGRADED_UNIT_MARK : null,
        },
        (tx) => request.handler.persist(tx, ctx, unit, outcome),
      );
    } catch (error: unknown) {
      if (error instanceof HighlightLeaseLostError) throw error;
      // The whole transaction rolled back, so the unit is still running.
      this.warn(ctx.job.id, unit, error);
      await this.retry(ctx, unit, HighlightErrorCode.HIGHLIGHT_STAGE_FAILED);
    }
  }

  private async retry(
    ctx: StageContext,
    unit: WorkUnit,
    errorCode: HighlightErrorCode,
  ): Promise<void> {
    // A unit that waits for a dependency gets the longer window (ADR-250).
    const exhausted = unit.attempts >= highlightUnitAttemptLimit(errorCode);
    await this.write(
      ctx,
      unit,
      exhausted
        ? { status: HighlightWorkUnitStatus.FAILED, errorCode }
        : {
            status: HighlightWorkUnitStatus.PENDING,
            nextAttemptAt: new Date(Date.now() + highlightBackoffMs(unit.attempts)),
            errorCode,
          },
    );
  }

  /** A permanent failure, unless a missing file can still be rebuilt by its producing stage. */
  private async fail(
    ctx: StageContext,
    unit: WorkUnit,
    outcome: UnitFailOutcome,
  ): Promise<HighlightUnitSettlement> {
    if (await this.rewind(ctx, unit, outcome)) return { rewound: true };
    await this.write(ctx, unit, {
      status: HighlightWorkUnitStatus.FAILED,
      errorCode: outcome.errorCode,
    });
    return outcome.endsStage === true ? { stageError: outcome.errorCode } : {};
  }

  /**
   * "Rewind once to its producer" (architecture 2.4). True when the unit was put back to wait for
   * the producing stage: either this call rewound it, or a parallel unit just did. A producer that
   * was already rebuilt once, or that did not succeed, is never rewound.
   */
  private rewind(ctx: StageContext, unit: WorkUnit, outcome: UnitFailOutcome): Promise<boolean> {
    const { errorCode, rewindTo } = outcome;
    const missing = HighlightErrorCode.HIGHLIGHT_ASSET_MISSING;
    if (errorCode !== missing || rewindTo === undefined || !this.isEarlier(rewindTo, unit.stage)) {
      return Promise.resolve(false);
    }
    const { jobId } = ctx.lease;
    return this.writer.commit(ctx.lease, async (tx) => {
      const producer = await this.state.findStageRun(tx, jobId, rewindTo);
      const used = producer?.errorCode === missing;
      const waiting = used && producer.status === HighlightStageStatus.PENDING;
      const succeeded =
        producer?.status === HighlightStageStatus.SUCCEEDED ||
        producer?.status === HighlightStageStatus.DEGRADED;
      if (!waiting && (used || !succeeded)) return false;
      if (!waiting) await this.state.rewindStage(tx, jobId, rewindTo, missing);
      await this.state.updateUnit(tx, unit.id, {
        status: HighlightWorkUnitStatus.PENDING,
        attempts: { decrement: 1 },
        errorCode: missing,
      });
      return true;
    });
  }

  private isEarlier(stage: HighlightStage, than: HighlightStage): boolean {
    return HIGHLIGHT_STAGE_ORDER.indexOf(stage) < HIGHLIGHT_STAGE_ORDER.indexOf(than);
  }

  /** One fenced unit write with the progress it changes, then the frame that reports it. */
  private async write(
    ctx: StageContext,
    unit: WorkUnit,
    data: Prisma.HighlightWorkUnitUpdateInput,
    alongside?: (tx: Prisma.TransactionClient) => Promise<void>,
  ): Promise<void> {
    const progress = await this.writer.commit(ctx.lease, async (tx) => {
      await alongside?.(tx);
      await this.state.updateUnit(tx, unit.id, data);
      return this.state.refreshProgress(tx, ctx.lease.jobId, unit.stage);
    });
    this.notifier.stage(ctx.lease.jobId, progress);
  }

  private warn(jobId: string, unit: WorkUnit, error: unknown): void {
    this.logger.warn(
      `unit failed jobId=${jobId} stage=${unit.stage} unit=${unit.unitKey} attempt=${String(unit.attempts)} error=${describeSafeError(error)}`,
    );
  }
}
