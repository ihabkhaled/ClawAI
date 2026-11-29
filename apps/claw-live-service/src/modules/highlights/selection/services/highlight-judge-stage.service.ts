import { Inject, Injectable, type OnModuleInit, Optional } from '@nestjs/common';
import { HighlightErrorCode, HighlightStage } from '@claw/shared-types';

import { HIGHLIGHT_STAGE_REGISTRY } from '../../contracts/constants/highlight-tokens.constants';
import { HighlightUnitOutcomeKind } from '../../contracts/enums/highlight-unit-outcome-kind.enum';
import type { HighlightStageRegistryPort } from '../../contracts/ports/highlight-stage-registry.port';
import type {
  FencedTx,
  HighlightStageHandler,
  HighlightUnitTally,
  StageContext,
  UnitOutcome,
  UnitSpec,
  WorkUnit,
} from '../../contracts/types/highlight-stage.types';
import {
  HIGHLIGHT_JUDGE_CALLS_PER_PICK,
  HIGHLIGHT_JUDGE_MAX_CONCURRENCY,
  HIGHLIGHT_SELECT_PHASE,
  HIGHLIGHT_SELECT_UNIT_KEY,
} from '../constants/highlight-judge.constants';
import { HighlightJudgeManager } from '../managers/highlight-judge.manager';
import { HighlightSelectManager } from '../managers/highlight-select.manager';
import { HighlightSelectionRepository } from '../repositories/highlight-selection.repository';
import { highlightSelectResultSchema } from '../schemas/highlight-selection-unit.schema';
import {
  highlightQuorum,
  planHighlightJudgeUnits,
} from '../utilities/highlight-judge-plan.utility';
import { HighlightSelectionPortsService } from './highlight-selection-ports.service';

/**
 * JUDGE: `model:P:batch:N` for the user's 3 to 5 picks (phase 0), then `select` (phase 1), which
 * turns the votes into clips. One pick whose provider is down fails many units, so no failed share
 * fails the stage by itself; `completionFailure` requires at least `minJudgeModels` picks that
 * each finished enough of their own batches (see highlightQuorum).
 */
@Injectable()
export class HighlightJudgeStageService implements HighlightStageHandler, OnModuleInit {
  readonly stage = HighlightStage.JUDGE;
  readonly optional = false;

  constructor(
    private readonly judge: HighlightJudgeManager,
    private readonly selection: HighlightSelectManager,
    private readonly repository: HighlightSelectionRepository,
    private readonly ports: HighlightSelectionPortsService,
    @Optional()
    @Inject(HIGHLIGHT_STAGE_REGISTRY)
    private readonly registry?: HighlightStageRegistryPort,
  ) {}

  onModuleInit(): void {
    if (this.ports.hasJudge()) this.registry?.register(this);
  }

  concurrency(ctx: StageContext): number {
    return Math.min(
      HIGHLIGHT_JUDGE_MAX_CONCURRENCY,
      ctx.job.picks.length * HIGHLIGHT_JUDGE_CALLS_PER_PICK,
    );
  }

  isApplicable(): boolean {
    return true;
  }

  async plan(ctx: StageContext): Promise<UnitSpec[]> {
    const candidates = await this.repository.listCandidates(ctx.job.id);
    return planHighlightJudgeUnits(
      ctx.job.id,
      ctx.job.picks.map((pick) => pick.position),
      candidates.map((candidate) => candidate.candidateKey),
    );
  }

  /** Selection runs only when enough of the panel answered. */
  planPhase(
    ctx: StageContext,
    phase: number,
    finished: readonly HighlightUnitTally[],
  ): Promise<UnitSpec[]> {
    const judged = highlightQuorum(finished).qualified.length >= ctx.policy.minJudgeModels;
    return Promise.resolve(
      phase === HIGHLIGHT_SELECT_PHASE && judged
        ? [{ unitKey: HIGHLIGHT_SELECT_UNIT_KEY, phase }]
        : [],
    );
  }

  runUnit(ctx: StageContext, unit: WorkUnit, signal: AbortSignal): Promise<UnitOutcome> {
    return unit.unitKey === HIGHLIGHT_SELECT_UNIT_KEY
      ? this.selection.select(ctx)
      : this.judge.run(ctx, unit, signal);
  }

  async persist(
    tx: FencedTx,
    ctx: StageContext,
    unit: WorkUnit,
    outcome: UnitOutcome,
  ): Promise<void> {
    if (outcome.kind !== HighlightUnitOutcomeKind.DONE) return;
    if (unit.unitKey === HIGHLIGHT_SELECT_UNIT_KEY) {
      await this.selection.persist(tx, ctx, outcome.result);
      return;
    }
    await this.judge.persist(tx, outcome.result);
  }

  completionFailure(
    ctx: StageContext,
    units: readonly HighlightUnitTally[],
  ): HighlightErrorCode | null {
    if (highlightQuorum(units).qualified.length < ctx.policy.minJudgeModels) {
      return HighlightErrorCode.HIGHLIGHT_MODEL_QUORUM;
    }
    const select = units.find((unit) => unit.unitKey === HIGHLIGHT_SELECT_UNIT_KEY);
    const result = highlightSelectResultSchema.safeParse(select?.result);
    if (!result.success) return HighlightErrorCode.HIGHLIGHT_STAGE_FAILED;
    return result.data.clips.length === 0 ? HighlightErrorCode.HIGHLIGHT_NO_CLIPS : null;
  }
}
