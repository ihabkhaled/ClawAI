import { Inject, Injectable, type OnModuleInit, Optional } from '@nestjs/common';
import { HighlightStage } from '@claw/shared-types';

import { HIGHLIGHT_STAGE_REGISTRY } from '../../contracts/constants/highlight-tokens.constants';
import { HighlightUnitOutcomeKind } from '../../contracts/enums/highlight-unit-outcome-kind.enum';
import type { HighlightStageRegistryPort } from '../../contracts/ports/highlight-stage-registry.port';
import type {
  FencedTx,
  HighlightStageHandler,
  StageContext,
  UnitOutcome,
  UnitSpec,
  WorkUnit,
} from '../../contracts/types/highlight-stage.types';
import { HIGHLIGHT_TRANSCRIBE_CONCURRENCY } from '../constants/highlight-analysis.constants';
import { HighlightTranscribeManager } from '../managers/highlight-transcribe.manager';
import { HighlightAnalysisPortsService } from './highlight-analysis-ports.service';

/** TRANSCRIBE: the speech in chunks of at most 29 seconds. A source with no audio has no units. */
@Injectable()
export class HighlightTranscribeStageService implements HighlightStageHandler, OnModuleInit {
  readonly stage = HighlightStage.TRANSCRIBE;
  readonly optional = false;

  constructor(
    private readonly transcribe: HighlightTranscribeManager,
    private readonly ports: HighlightAnalysisPortsService,
    @Optional()
    @Inject(HIGHLIGHT_STAGE_REGISTRY)
    private readonly registry?: HighlightStageRegistryPort,
  ) {}

  onModuleInit(): void {
    if (this.ports.hasMedia()) this.registry?.register(this);
  }

  concurrency(): number {
    return HIGHLIGHT_TRANSCRIBE_CONCURRENCY;
  }

  isApplicable(): boolean {
    return true;
  }

  plan(ctx: StageContext): Promise<UnitSpec[]> {
    return this.transcribe.plan(ctx);
  }

  runUnit(ctx: StageContext, unit: WorkUnit, signal: AbortSignal): Promise<UnitOutcome> {
    return this.transcribe.run(ctx, unit, signal);
  }

  async persist(
    tx: FencedTx,
    ctx: StageContext,
    _unit: WorkUnit,
    outcome: UnitOutcome,
  ): Promise<void> {
    if (outcome.kind !== HighlightUnitOutcomeKind.DONE) return;
    await this.transcribe.persist(tx, ctx.job.id, outcome.result);
  }
}
