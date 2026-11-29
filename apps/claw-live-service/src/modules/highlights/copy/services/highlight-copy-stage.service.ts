import { Inject, Injectable, type OnModuleInit, Optional } from '@nestjs/common';
import { HighlightStage } from '@claw/shared-types';

import { HIGHLIGHT_FIRST_PHASE } from '../../contracts/constants/highlight-engine.constants';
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
import {
  HIGHLIGHT_COPY_CONCURRENCY,
  HIGHLIGHT_COPY_UNIT_PREFIX,
} from '../constants/highlight-copy.constants';
import { HighlightCopyManager } from '../managers/highlight-copy.manager';
import { HighlightCopyRepository } from '../repositories/highlight-copy.repository';
import { HighlightCopyPortsService } from './highlight-copy-ports.service';

/** COPY: one unit `clip:R` per clip. A unit that cannot write leaves the clip's template text. */
@Injectable()
export class HighlightCopyStageService implements HighlightStageHandler, OnModuleInit {
  readonly stage = HighlightStage.COPY;
  /** The clips already have text, so this stage never has to fail the job. */
  readonly optional = true;

  constructor(
    private readonly copy: HighlightCopyManager,
    private readonly repository: HighlightCopyRepository,
    private readonly ports: HighlightCopyPortsService,
    @Optional()
    @Inject(HIGHLIGHT_STAGE_REGISTRY)
    private readonly registry?: HighlightStageRegistryPort,
  ) {}

  onModuleInit(): void {
    if (this.ports.hasModels()) this.registry?.register(this);
  }

  concurrency(): number {
    return HIGHLIGHT_COPY_CONCURRENCY;
  }

  isApplicable(): boolean {
    return true;
  }

  async plan(ctx: StageContext): Promise<UnitSpec[]> {
    const clips = await this.repository.listClips(ctx.job.id);
    return clips.map((clip) => ({
      unitKey: `${HIGHLIGHT_COPY_UNIT_PREFIX}${String(clip.rank)}`,
      phase: HIGHLIGHT_FIRST_PHASE,
      input: { clipId: clip.id },
    }));
  }

  runUnit(ctx: StageContext, unit: WorkUnit, signal: AbortSignal): Promise<UnitOutcome> {
    return this.copy.run(ctx, unit, signal);
  }

  async persist(
    tx: FencedTx,
    ctx: StageContext,
    _unit: WorkUnit,
    outcome: UnitOutcome,
  ): Promise<void> {
    if (outcome.kind !== HighlightUnitOutcomeKind.DONE) return;
    await this.copy.persist(tx, ctx, outcome.result);
  }
}
