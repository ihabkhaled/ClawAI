import { Inject, Injectable, type OnModuleInit, Optional } from '@nestjs/common';
import { HighlightErrorCode, HighlightStage } from '@claw/shared-types';

import { HIGHLIGHT_FIRST_PHASE } from '../../contracts/constants/highlight-engine.constants';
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
  HIGHLIGHT_CANDIDATE_CONCURRENCY,
  HIGHLIGHT_CANDIDATE_MERGE_KEY,
  HIGHLIGHT_CANDIDATE_MERGE_PHASE,
  HIGHLIGHT_CANDIDATE_UNIT_PREFIX,
} from '../constants/highlight-candidate.constants';
import { HighlightCandidateManager } from '../managers/highlight-candidate.manager';
import { highlightMergeResultSchema } from '../schemas/highlight-selection-unit.schema';
import { highlightWindowCount } from '../utilities/highlight-candidate-window.utility';

/** CANDIDATES: `window:N` (phase 0), then `merge` (phase 1). */
@Injectable()
export class HighlightCandidatesStageService implements HighlightStageHandler, OnModuleInit {
  readonly stage = HighlightStage.CANDIDATES;
  readonly optional = false;

  constructor(
    private readonly candidates: HighlightCandidateManager,
    @Optional()
    @Inject(HIGHLIGHT_STAGE_REGISTRY)
    private readonly registry?: HighlightStageRegistryPort,
  ) {}

  onModuleInit(): void {
    this.registry?.register(this);
  }

  concurrency(): number {
    return HIGHLIGHT_CANDIDATE_CONCURRENCY;
  }

  isApplicable(): boolean {
    return true;
  }

  plan(ctx: StageContext): Promise<UnitSpec[]> {
    return Promise.resolve(
      Array.from({ length: highlightWindowCount(ctx.job.durationMs) }, (_unused, window) => ({
        unitKey: `${HIGHLIGHT_CANDIDATE_UNIT_PREFIX}${String(window)}`,
        phase: HIGHLIGHT_FIRST_PHASE,
        input: { window },
      })),
    );
  }

  planPhase(_ctx: StageContext, phase: number): Promise<UnitSpec[]> {
    return Promise.resolve(
      phase === HIGHLIGHT_CANDIDATE_MERGE_PHASE
        ? [{ unitKey: HIGHLIGHT_CANDIDATE_MERGE_KEY, phase }]
        : [],
    );
  }

  runUnit(ctx: StageContext, unit: WorkUnit): Promise<UnitOutcome> {
    return unit.unitKey === HIGHLIGHT_CANDIDATE_MERGE_KEY
      ? this.candidates.merge(ctx)
      : this.candidates.window(ctx, unit);
  }

  async persist(
    tx: FencedTx,
    ctx: StageContext,
    unit: WorkUnit,
    outcome: UnitOutcome,
  ): Promise<void> {
    if (outcome.kind !== HighlightUnitOutcomeKind.DONE) return;
    if (unit.unitKey !== HIGHLIGHT_CANDIDATE_MERGE_KEY) return;
    await this.candidates.persistMerge(tx, ctx, outcome.result);
  }

  /** A video with no observed moment gets no clip: nothing weak is made up to fill the list. */
  completionFailure(
    _ctx: StageContext,
    units: readonly HighlightUnitTally[],
  ): HighlightErrorCode | null {
    const merge = units.find((unit) => unit.unitKey === HIGHLIGHT_CANDIDATE_MERGE_KEY);
    const result = highlightMergeResultSchema.safeParse(merge?.result);
    if (!result.success) return HighlightErrorCode.HIGHLIGHT_STAGE_FAILED;
    return result.data.candidates.length === 0 ? HighlightErrorCode.HIGHLIGHT_NO_CLIPS : null;
  }
}
