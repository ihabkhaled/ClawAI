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
  HIGHLIGHT_OBSERVE_CONCURRENCY,
  HIGHLIGHT_OBSERVE_UNIT_PREFIX,
} from '../constants/highlight-analysis.constants';
import { HighlightObserveManager } from '../managers/highlight-observe.manager';
import { highlightObserveUnitResultSchema } from '../schemas/highlight-analysis-unit.schema';
import { planHighlightBlocks } from '../utilities/highlight-observe-plan.utility';
import { HighlightAnalysisPortsService } from './highlight-analysis-ports.service';

/** OBSERVE: the platform vision chain views the sweep sheets, one charge block a unit. */
@Injectable()
export class HighlightObserveStageService implements HighlightStageHandler, OnModuleInit {
  readonly stage = HighlightStage.OBSERVE;
  readonly optional = false;

  constructor(
    private readonly observe: HighlightObserveManager,
    private readonly ports: HighlightAnalysisPortsService,
    @Optional()
    @Inject(HIGHLIGHT_STAGE_REGISTRY)
    private readonly registry?: HighlightStageRegistryPort,
  ) {}

  onModuleInit(): void {
    if (this.ports.hasObserve()) this.registry?.register(this);
  }

  concurrency(): number {
    return HIGHLIGHT_OBSERVE_CONCURRENCY;
  }

  isApplicable(): boolean {
    return true;
  }

  plan(ctx: StageContext): Promise<UnitSpec[]> {
    return Promise.resolve(
      planHighlightBlocks(ctx.job.durationMs).map((block, index) => ({
        unitKey: `${HIGHLIGHT_OBSERVE_UNIT_PREFIX}${String(index)}`,
        phase: HIGHLIGHT_FIRST_PHASE,
        input: { ...block },
      })),
    );
  }

  /** A whole source with no sheet to view is a failure: nobody would have looked at it. */
  completionFailure(
    _ctx: StageContext,
    units: readonly HighlightUnitTally[],
  ): HighlightErrorCode | null {
    const viewed = units.some((unit) => {
      const result = highlightObserveUnitResultSchema.safeParse(unit.result);
      return result.success && result.data.sheetsViewed > 0;
    });
    return viewed ? null : HighlightErrorCode.HIGHLIGHT_STAGE_FAILED;
  }

  runUnit(ctx: StageContext, unit: WorkUnit, signal: AbortSignal): Promise<UnitOutcome> {
    return this.observe.run(ctx, unit, signal);
  }

  async persist(
    tx: FencedTx,
    ctx: StageContext,
    unit: WorkUnit,
    outcome: UnitOutcome,
  ): Promise<void> {
    if (outcome.kind !== HighlightUnitOutcomeKind.DONE) return;
    await this.observe.persist(tx, ctx.job.id, unit.unitKey, outcome.result);
  }
}
