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
  HIGHLIGHT_LOOK_CONCURRENCY,
  HIGHLIGHT_LOOK_PHASE,
  HIGHLIGHT_LOOK_UNIT_PREFIX,
} from '../constants/highlight-close-look.constants';
import {
  HIGHLIGHT_CANDIDATE_CONCURRENCY,
  HIGHLIGHT_CANDIDATE_MERGE_KEY,
  HIGHLIGHT_CANDIDATE_MERGE_PHASE,
  HIGHLIGHT_CANDIDATE_UNIT_PREFIX,
} from '../constants/highlight-candidate.constants';
import { HighlightCandidateLookManager } from '../managers/highlight-candidate-look.manager';
import { HighlightCandidateManager } from '../managers/highlight-candidate.manager';
import { highlightMergeResultSchema } from '../schemas/highlight-selection-unit.schema';
import { highlightCandidateKey } from '../utilities/highlight-candidate-merge.utility';
import { highlightWindowCount } from '../utilities/highlight-candidate-window.utility';
import { planHighlightLookUnits } from '../utilities/highlight-look-plan.utility';
import { HighlightSelectionPortsService } from './highlight-selection-ports.service';

/**
 * CANDIDATES: `window:N` (phase 0), then `merge` (phase 1), then `look:N` (phase 2), planned only when a
 * pick of the job sees images and the media tool is there: each shortlisted candidate's own close-look
 * sheet (8 frames from its start to its end) that the seeing judges receive. A job whose picks all read
 * text has no phase 2 and runs exactly as before.
 */
@Injectable()
export class HighlightCandidatesStageService implements HighlightStageHandler, OnModuleInit {
  readonly stage = HighlightStage.CANDIDATES;
  readonly optional = false;

  constructor(
    private readonly candidates: HighlightCandidateManager,
    private readonly looks: HighlightCandidateLookManager,
    private readonly ports: HighlightSelectionPortsService,
    @Optional()
    @Inject(HIGHLIGHT_STAGE_REGISTRY)
    private readonly registry?: HighlightStageRegistryPort,
  ) {}

  onModuleInit(): void {
    this.registry?.register(this);
  }

  concurrency(ctx: StageContext): number {
    return this.isLooking(ctx) ? HIGHLIGHT_LOOK_CONCURRENCY : HIGHLIGHT_CANDIDATE_CONCURRENCY;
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

  planPhase(
    ctx: StageContext,
    phase: number,
    finished: readonly HighlightUnitTally[],
  ): Promise<UnitSpec[]> {
    if (phase === HIGHLIGHT_CANDIDATE_MERGE_PHASE) {
      return Promise.resolve([{ unitKey: HIGHLIGHT_CANDIDATE_MERGE_KEY, phase }]);
    }
    if (phase !== HIGHLIGHT_LOOK_PHASE || !this.isLooking(ctx)) return Promise.resolve([]);
    // The keys are the merge's own, in its order (`highlightCandidateKey(index)`): the stored rows.
    const merged = highlightMergeResultSchema.safeParse(
      finished.find((unit) => unit.unitKey === HIGHLIGHT_CANDIDATE_MERGE_KEY)?.result,
    );
    return Promise.resolve(
      merged.success
        ? planHighlightLookUnits(
            merged.data.candidates.map((_item, index) => highlightCandidateKey(index)),
          )
        : [],
    );
  }

  runUnit(ctx: StageContext, unit: WorkUnit, signal: AbortSignal): Promise<UnitOutcome> {
    if (unit.unitKey === HIGHLIGHT_CANDIDATE_MERGE_KEY) return this.candidates.merge(ctx);
    return unit.unitKey.startsWith(HIGHLIGHT_LOOK_UNIT_PREFIX)
      ? this.looks.run(ctx, unit, signal)
      : this.candidates.window(ctx, unit);
  }

  async persist(
    tx: FencedTx,
    ctx: StageContext,
    unit: WorkUnit,
    outcome: UnitOutcome,
  ): Promise<void> {
    if (outcome.kind !== HighlightUnitOutcomeKind.DONE) return;
    if (unit.unitKey === HIGHLIGHT_CANDIDATE_MERGE_KEY) {
      await this.candidates.persistMerge(tx, ctx, outcome.result);
    } else if (unit.unitKey.startsWith(HIGHLIGHT_LOOK_UNIT_PREFIX)) {
      await this.looks.persist(tx, ctx, outcome.result);
    }
  }

  /** True when some pick sees images and the media tool can cut the sheets they would be sent. */
  private isLooking(ctx: StageContext): boolean {
    return this.ports.hasLook() && ctx.job.picks.some((pick) => pick.supportsVision);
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
