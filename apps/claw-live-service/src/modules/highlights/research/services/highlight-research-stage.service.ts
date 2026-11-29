import { Inject, Injectable, type OnModuleInit, Optional } from '@nestjs/common';
import { HighlightStage } from '@claw/shared-types';

import { HIGHLIGHT_FIRST_PHASE } from '../../contracts/constants/highlight-engine.constants';
import { HIGHLIGHT_STAGE_REGISTRY } from '../../contracts/constants/highlight-tokens.constants';
import { HighlightUnitOutcomeKind } from '../../contracts/enums/highlight-unit-outcome-kind.enum';
import type { HighlightStageRegistryPort } from '../../contracts/ports/highlight-stage-registry.port';
import { highlightResearchBriefSchema } from '../../contracts/schemas/highlight-research-brief.schema';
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
  HIGHLIGHT_RESEARCH_BRIEF_KEY,
  HIGHLIGHT_RESEARCH_CONCURRENCY,
  HIGHLIGHT_RESEARCH_IDENTIFY_KEY,
} from '../constants/highlight-research.constants';
import { HighlightResearchManager } from '../managers/highlight-research.manager';
import { HighlightResearchRepository } from '../repositories/highlight-research.repository';
import { highlightQueryResultSchema } from '../schemas/highlight-research-reply.schema';
import { planHighlightResearchPhase } from '../utilities/highlight-research-plan.utility';

/**
 * RESEARCH: identify (phase 0), one unit per search (phase 1), then the brief. Optional: a failed
 * unit degrades the job and never fails it.
 */
@Injectable()
export class HighlightResearchStageService implements HighlightStageHandler, OnModuleInit {
  readonly stage = HighlightStage.RESEARCH;
  readonly optional = true;

  constructor(
    private readonly research: HighlightResearchManager,
    private readonly repository: HighlightResearchRepository,
    @Optional()
    @Inject(HIGHLIGHT_STAGE_REGISTRY)
    private readonly registry?: HighlightStageRegistryPort,
  ) {}

  onModuleInit(): void {
    if (this.research.isAvailable()) this.registry?.register(this);
  }

  concurrency(): number {
    return HIGHLIGHT_RESEARCH_CONCURRENCY;
  }

  isApplicable(): boolean {
    return true;
  }

  plan(): Promise<UnitSpec[]> {
    return Promise.resolve([
      { unitKey: HIGHLIGHT_RESEARCH_IDENTIFY_KEY, phase: HIGHLIGHT_FIRST_PHASE },
    ]);
  }

  planPhase(
    _ctx: StageContext,
    phase: number,
    finished: readonly HighlightUnitTally[],
  ): Promise<UnitSpec[]> {
    return Promise.resolve(planHighlightResearchPhase(phase, finished));
  }

  runUnit(ctx: StageContext, unit: WorkUnit, signal: AbortSignal): Promise<UnitOutcome> {
    if (unit.unitKey === HIGHLIGHT_RESEARCH_IDENTIFY_KEY) {
      return this.research.identify(ctx, unit, signal);
    }
    return unit.unitKey === HIGHLIGHT_RESEARCH_BRIEF_KEY
      ? this.research.brief(ctx, unit, signal)
      : this.research.query(ctx, unit, signal);
  }

  /** Safe to run again: the notes of a query are replaced and the brief is overwritten. */
  async persist(
    tx: FencedTx,
    ctx: StageContext,
    unit: WorkUnit,
    outcome: UnitOutcome,
  ): Promise<void> {
    if (outcome.kind !== HighlightUnitOutcomeKind.DONE) return;
    if (unit.unitKey === HIGHLIGHT_RESEARCH_IDENTIFY_KEY) return;
    if (unit.unitKey === HIGHLIGHT_RESEARCH_BRIEF_KEY) {
      const brief = highlightResearchBriefSchema.parse(outcome.result);
      await this.repository.saveBrief(tx, ctx.job.id, brief);
      return;
    }
    const found = highlightQueryResultSchema.parse(outcome.result);
    await this.repository.replaceNotes(tx, ctx.job.id, found.query, found.notes);
  }
}
