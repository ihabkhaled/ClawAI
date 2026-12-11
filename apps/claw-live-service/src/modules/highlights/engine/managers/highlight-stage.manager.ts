import { HighlightErrorCode, type HighlightStage, HighlightStageStatus } from '@claw/shared-types';
import { Injectable } from '@nestjs/common';

import { HighlightJobStatus } from '../../../../generated/prisma';
import type {
  HighlightStageHandler,
  StageContext,
  UnitSpec,
} from '../../contracts/types/highlight-stage.types';
import { HIGHLIGHT_DEGRADED_UNIT_MARK } from '../constants/highlight-engine-runtime.constants';
import { HighlightStageResultKind } from '../enums/highlight-stage-result-kind.enum';
import { HighlightJobStateRepository } from '../repositories/highlight-job-state.repository';
import { HighlightEngineNotifierService } from '../services/highlight-engine-notifier.service';
import { HighlightFencedWriterService } from '../services/highlight-fenced-writer.service';
import type {
  HighlightJobSession,
  HighlightStageResult,
  HighlightUnitRow,
} from '../types/highlight-engine.types';
import { toJobRuntime } from '../utilities/highlight-job-runtime.utility';
import {
  assertUnitSpecs,
  exceedsFailedShare,
  failedShareCode,
  failsEarly,
  highlightWavePlan,
  toUnitTally,
} from '../utilities/highlight-unit.utility';
import { HighlightWaveManager } from './highlight-wave.manager';

/**
 * One stage of one job: plan its units, run them wave by wave (planPhase plans a later wave from
 * the earlier results), then judge it. A failed required stage fails the job; a failed optional
 * stage is recorded and the job goes on.
 */
@Injectable()
export class HighlightStageManager {
  constructor(
    private readonly writer: HighlightFencedWriterService,
    private readonly state: HighlightJobStateRepository,
    private readonly waves: HighlightWaveManager,
    private readonly notifier: HighlightEngineNotifierService,
  ) {}

  async run(
    session: HighlightJobSession,
    handler: HighlightStageHandler,
  ): Promise<HighlightStageResult> {
    // The job is read again at each stage start: earlier stages add to it (the research brief).
    const row = await this.state.findJob(session.lease.jobId);
    const ctx: StageContext = {
      lease: session.lease,
      job: row === null ? session.job : toJobRuntime(row),
      policy: session.policy,
      plan: session.plan,
    };
    const existing = await this.state.listUnits(ctx.job.id, handler.stage);
    if (existing.length === 0 && !handler.isApplicable(ctx)) {
      await this.finish(session, handler.stage, HighlightStageStatus.SKIPPED, null);
      return { kind: HighlightStageResultKind.NEXT };
    }
    const specs = await handler.plan(ctx);
    assertUnitSpecs(specs, null);
    await this.addUnits(session, handler.stage, specs);
    return this.runWaves(session, handler, ctx);
  }

  private async runWaves(
    session: HighlightJobSession,
    handler: HighlightStageHandler,
    ctx: StageContext,
  ): Promise<HighlightStageResult> {
    let askingEnded = false;
    for (;;) {
      if (session.keeper.signal.aborted) return { kind: HighlightStageResultKind.INTERRUPTED };
      const units = await this.state.listUnits(ctx.job.id, handler.stage);
      const { openPhase, askPhase } = highlightWavePlan(units);
      const early = failsEarly(handler, units);
      if (!askingEnded && !early && askPhase !== null && handler.planPhase !== undefined) {
        const finished = units.filter((unit) => unit.phase < askPhase).map(toUnitTally);
        const next = await handler.planPhase(ctx, askPhase, finished);
        assertUnitSpecs(next, askPhase);
        // An empty answer ends the asking; a higher phase `plan` returned still runs.
        askingEnded = next.length === 0;
        if (!askingEnded) await this.addUnits(session, handler.stage, next);
        continue;
      }
      if (openPhase === null || early) return this.conclude(session, handler, ctx, units);
      const request = { session, handler, job: ctx.job, phase: openPhase };
      const result = await this.waves.run(request);
      if (result.kind === HighlightStageResultKind.FAIL) {
        await this.finish(session, handler.stage, HighlightStageStatus.FAILED, result.errorCode);
        return handler.optional ? { kind: HighlightStageResultKind.NEXT } : result;
      }
      if (result.kind !== HighlightStageResultKind.NEXT) return result;
    }
  }

  private async addUnits(
    session: HighlightJobSession,
    stage: HighlightStage,
    specs: readonly UnitSpec[],
  ): Promise<void> {
    const { lease } = session;
    const progress = await this.writer.bookkeep(lease, [HighlightJobStatus.RUNNING], async (tx) => {
      await this.state.insertUnits(tx, lease.jobId, stage, specs);
      await this.state.startStage(tx, lease.jobId, stage);
      return this.state.refreshProgress(tx, lease.jobId, stage);
    });
    this.notifier.stage(lease.jobId, progress);
  }

  /** Every unit ended (or too many failed): the stage's verdict. */
  private async conclude(
    session: HighlightJobSession,
    handler: HighlightStageHandler,
    ctx: StageContext,
    units: readonly HighlightUnitRow[],
  ): Promise<HighlightStageResult> {
    const tallies = units.map(toUnitTally);
    const failed = tallies.filter((tally) => tally.failed).length;
    const errorCode = exceedsFailedShare(handler.stage, failed, units.length)
      ? failedShareCode(handler.stage, units)
      : (handler.completionFailure?.(ctx, tallies) ?? null);
    const degraded =
      failed > 0 || units.some((unit) => unit.errorCode === HIGHLIGHT_DEGRADED_UNIT_MARK);
    const passed = degraded ? HighlightStageStatus.DEGRADED : HighlightStageStatus.SUCCEEDED;
    const status = errorCode === null ? passed : HighlightStageStatus.FAILED;
    await this.finish(session, handler.stage, status, errorCode);
    return errorCode !== null && !handler.optional
      ? { kind: HighlightStageResultKind.FAIL, errorCode }
      : { kind: HighlightStageResultKind.NEXT };
  }

  private async finish(
    session: HighlightJobSession,
    stage: HighlightStage,
    status: HighlightStageStatus,
    errorCode: HighlightErrorCode | null,
  ): Promise<void> {
    const { lease } = session;
    const progress = await this.writer.commit(lease, async (tx) => {
      const run = await this.state.findStageRun(tx, lease.jobId, stage);
      // A stage that was rebuilt keeps the mark, so it is never rewound a second time.
      const mark = HighlightErrorCode.HIGHLIGHT_ASSET_MISSING;
      const kept = run?.errorCode === mark ? mark : null;
      await this.state.finishStage(tx, lease.jobId, stage, {
        status,
        errorCode: errorCode ?? kept,
      });
      return this.state.refreshProgress(tx, lease.jobId, stage);
    });
    this.notifier.stage(lease.jobId, progress);
  }
}
