import { HighlightErrorCode, HighlightStage } from '@claw/shared-types';
import { Inject, Injectable, type OnModuleInit, Optional } from '@nestjs/common';

import {
  HIGHLIGHT_CHARGE_PORT,
  HIGHLIGHT_CLIP_STORE_PORT,
  HIGHLIGHT_FENCED_WRITER,
  HIGHLIGHT_MEDIA_TOOL_PORT,
  HIGHLIGHT_MEDIA_WORKSPACE_PORT,
  HIGHLIGHT_STAGE_REGISTRY,
} from '../../contracts/constants/highlight-tokens.constants';
import { HIGHLIGHT_FIRST_PHASE } from '../../contracts/constants/highlight-engine.constants';
import { HighlightUnitOutcomeKind } from '../../contracts/enums/highlight-unit-outcome-kind.enum';
import type { ChargePort } from '../../contracts/ports/highlight-charge.port';
import type { ClipStorePort } from '../../contracts/ports/highlight-clip-store.port';
import type { HighlightFencedWriterPort } from '../../contracts/ports/highlight-fenced-writer.port';
import type { MediaToolPort } from '../../contracts/ports/highlight-media-tool.port';
import type { MediaWorkspacePort } from '../../contracts/ports/highlight-media-workspace.port';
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
  HIGHLIGHT_RENDER_CONCURRENCY,
  HIGHLIGHT_RENDER_UNIT_PREFIX,
} from '../constants/highlight-render.constants';
import { HighlightRenderResultKind } from '../enums/highlight-render-result-kind.enum';
import { HighlightRenderUnitManager } from '../managers/highlight-render-unit.manager';
import { HighlightRenderRecordManager } from '../managers/highlight-render-record.manager';
import { HighlightRenderRepository } from '../repositories/highlight-render.repository';
import { highlightRenderResultSchema } from '../schemas/highlight-render.schema';
import { highlightJobAspects } from '../utilities/highlight-render-aspect.utility';

/**
 * RENDER: one unit per clip and output shape. The unit renders, charges one rendition and stores
 * the files; `persist` records them and marks the rendition READY in the transaction that marks the
 * unit DONE. It registers only when every port it needs exists, so a missing package disables the
 * engine and never stops the service from starting.
 */
@Injectable()
export class HighlightRenderStageService implements HighlightStageHandler, OnModuleInit {
  readonly stage = HighlightStage.RENDER;
  /** A failed rendition fails only its clip (the stage rules allow every unit to fail). */
  readonly optional = false;

  constructor(
    private readonly repository: HighlightRenderRepository,
    private readonly units: HighlightRenderUnitManager,
    private readonly records: HighlightRenderRecordManager,
    @Optional()
    @Inject(HIGHLIGHT_STAGE_REGISTRY)
    private readonly registry?: HighlightStageRegistryPort,
    @Optional()
    @Inject(HIGHLIGHT_FENCED_WRITER)
    private readonly writer?: HighlightFencedWriterPort,
    @Optional() @Inject(HIGHLIGHT_CHARGE_PORT) private readonly charge?: ChargePort,
    @Optional()
    @Inject(HIGHLIGHT_MEDIA_WORKSPACE_PORT)
    private readonly workspace?: MediaWorkspacePort,
    @Optional() @Inject(HIGHLIGHT_MEDIA_TOOL_PORT) private readonly tools?: MediaToolPort,
    @Optional() @Inject(HIGHLIGHT_CLIP_STORE_PORT) private readonly store?: ClipStorePort,
  ) {}

  onModuleInit(): void {
    const ready = [this.writer, this.charge, this.workspace, this.tools, this.store].every(
      (port) => port !== undefined,
    );
    if (ready) this.registry?.register(this);
  }

  concurrency(): number {
    return HIGHLIGHT_RENDER_CONCURRENCY;
  }

  isApplicable(): boolean {
    return true;
  }

  /** The best clips first, so they are downloadable while the others still render. */
  async plan(ctx: StageContext): Promise<UnitSpec[]> {
    const clips = await this.repository.listRenderableClips(ctx.job.id);
    return clips.flatMap((clip) =>
      highlightJobAspects(ctx.job.aspect).map((aspect) => ({
        unitKey: `${HIGHLIGHT_RENDER_UNIT_PREFIX}:${clip.id}:${aspect}`,
        phase: HIGHLIGHT_FIRST_PHASE,
        input: { clipId: clip.id, aspect },
      })),
    );
  }

  runUnit(
    ctx: StageContext,
    unit: WorkUnit,
    signal: AbortSignal,
    progress: (fraction: number) => void,
  ): Promise<UnitOutcome> {
    return this.units.run(ctx, unit, signal, progress);
  }

  async persist(
    tx: FencedTx,
    ctx: StageContext,
    _unit: WorkUnit,
    outcome: UnitOutcome,
  ): Promise<void> {
    if (outcome.kind !== HighlightUnitOutcomeKind.DONE) return;
    const result = highlightRenderResultSchema.safeParse(outcome.result);
    if (!result.success) {
      throw new TypeError(`invalid render result (${HighlightErrorCode.HIGHLIGHT_RENDER_FAILED})`);
    }
    if (result.data.kind === HighlightRenderResultKind.RENDERED) {
      await this.records.record(tx, ctx.job.id, result.data);
    }
  }
}
