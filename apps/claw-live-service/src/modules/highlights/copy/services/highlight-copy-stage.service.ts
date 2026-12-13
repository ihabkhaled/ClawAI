import { Inject, Injectable, type OnModuleInit, Optional } from '@nestjs/common';
import { HighlightStage } from '@claw/shared-types';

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
import { highlightClipResearchCount } from '../../contracts/utilities/highlight-platform-calls.utility';
import {
  HIGHLIGHT_CLIP_RESEARCH_COPY_PHASE,
  HIGHLIGHT_CLIP_RESEARCH_UNIT_PREFIX,
} from '../constants/highlight-clip-research.constants';
import {
  HIGHLIGHT_COPY_CONCURRENCY,
  HIGHLIGHT_COPY_UNIT_PREFIX,
} from '../constants/highlight-copy.constants';
import { HighlightClipResearchManager } from '../managers/highlight-clip-research.manager';
import { HighlightCopyManager } from '../managers/highlight-copy.manager';
import { HighlightCopyRepository } from '../repositories/highlight-copy.repository';
import { highlightClipResearchResultSchema } from '../schemas/highlight-clip-research.schema';
import { HighlightCopyPortsService } from './highlight-copy-ports.service';

/**
 * COPY: one unit `clip:R` per clip. A unit that cannot write leaves the clip's template text. When a
 * web search and a platform model exist, the best clips first get a `research:R` unit (phase 0) and
 * their `clip:R` waits for it (phase 1, planned from the finished research units), so the copy call
 * reads the clip's fact sheet. A clip with no research unit, or whose research ended with no sheet,
 * is written exactly as before.
 */
@Injectable()
export class HighlightCopyStageService implements HighlightStageHandler, OnModuleInit {
  readonly stage = HighlightStage.COPY;
  /** The clips already have text, so this stage never has to fail the job. */
  readonly optional = true;

  constructor(
    private readonly copy: HighlightCopyManager,
    private readonly research: HighlightClipResearchManager,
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
    // Every selected clip, by the one rule the estimate prices (a job's clips never pass its plan's maxClips).
    const researched = this.ports.canResearch() ? highlightClipResearchCount(clips.length) : 0;
    return clips.map((clip, index) =>
      index < researched
        ? {
            unitKey: `${HIGHLIGHT_CLIP_RESEARCH_UNIT_PREFIX}${String(clip.rank)}`,
            phase: HIGHLIGHT_FIRST_PHASE,
            input: { clipId: clip.id },
          }
        : {
            unitKey: `${HIGHLIGHT_COPY_UNIT_PREFIX}${String(clip.rank)}`,
            phase: HIGHLIGHT_FIRST_PHASE,
            input: { clipId: clip.id },
          },
    );
  }

  /**
   * The copy of every researched clip, with the sheet its research unit found (none when the unit
   * failed or found nothing). Deterministic: it reads the clips and the finished units only.
   */
  async planPhase(
    ctx: StageContext,
    phase: number,
    finished: readonly HighlightUnitTally[],
  ): Promise<UnitSpec[]> {
    if (phase !== HIGHLIGHT_CLIP_RESEARCH_COPY_PHASE) return [];
    const sheets = new Map(
      finished
        .filter((unit) => unit.unitKey.startsWith(HIGHLIGHT_CLIP_RESEARCH_UNIT_PREFIX))
        .map((unit) => [
          unit.unitKey.slice(HIGHLIGHT_CLIP_RESEARCH_UNIT_PREFIX.length),
          highlightClipResearchResultSchema.safeParse(unit.result),
        ]),
    );
    if (sheets.size === 0) return [];
    const clips = await this.repository.listClips(ctx.job.id);
    return clips.flatMap((clip) => {
      const found = sheets.get(String(clip.rank));
      if (found === undefined) return [];
      return [
        {
          unitKey: `${HIGHLIGHT_COPY_UNIT_PREFIX}${String(clip.rank)}`,
          phase,
          input: { clipId: clip.id, sheet: found.success ? found.data.sheet : null },
        },
      ];
    });
  }

  runUnit(ctx: StageContext, unit: WorkUnit, signal: AbortSignal): Promise<UnitOutcome> {
    return unit.unitKey.startsWith(HIGHLIGHT_CLIP_RESEARCH_UNIT_PREFIX)
      ? this.research.run(ctx, unit, signal)
      : this.copy.run(ctx, unit, signal);
  }

  /**
   * A research unit writes nothing: its sheet is the unit's own stored result, which the copy unit
   * is planned from, so a repeat leaves nothing twice. The copy of a clip is written as before.
   */
  async persist(
    tx: FencedTx,
    ctx: StageContext,
    unit: WorkUnit,
    outcome: UnitOutcome,
  ): Promise<void> {
    if (outcome.kind !== HighlightUnitOutcomeKind.DONE) return;
    if (unit.unitKey.startsWith(HIGHLIGHT_CLIP_RESEARCH_UNIT_PREFIX)) return;
    await this.copy.persist(tx, ctx, outcome.result);
  }
}
