import {
  HighlightErrorCode,
  HighlightEventType,
  HighlightStage,
  HighlightClipStatus as HighlightWireClipStatus,
  HighlightRenditionStatus as HighlightWireRenditionStatus,
} from '@claw/shared-types';
import { Inject, Injectable, Logger, Optional } from '@nestjs/common';

import { HighlightAssetKind, HighlightChargeKind } from '../../../../generated/prisma';
import {
  HIGHLIGHT_CHARGE_PORT,
  HIGHLIGHT_EVENT_PORT,
  HIGHLIGHT_FENCED_WRITER,
  HIGHLIGHT_MEDIA_TOOL_PORT,
  HIGHLIGHT_MEDIA_WORKSPACE_PORT,
} from '../../contracts/constants/highlight-tokens.constants';
import { HighlightChargeOutcomeKind } from '../../contracts/enums/highlight-charge-outcome-kind.enum';
import { HighlightUnitOutcomeKind } from '../../contracts/enums/highlight-unit-outcome-kind.enum';
import { HighlightError } from '../../contracts/errors/highlight.error';
import type { ChargePort } from '../../contracts/ports/highlight-charge.port';
import type { EventPort } from '../../contracts/ports/highlight-event.port';
import type { HighlightFencedWriterPort } from '../../contracts/ports/highlight-fenced-writer.port';
import type { MediaToolPort } from '../../contracts/ports/highlight-media-tool.port';
import type { MediaWorkspacePort } from '../../contracts/ports/highlight-media-workspace.port';
import type {
  StageContext,
  UnitFailOutcome,
  UnitOutcome,
  WorkUnit,
} from '../../contracts/types/highlight-stage.types';
import { highlightRenderChargeKey } from '../../contracts/utilities/highlight-charge-key.utility';
import { HIGHLIGHT_RENDER_VERSION } from '../constants/highlight-render.constants';
import { HighlightRenderResultKind } from '../enums/highlight-render-result-kind.enum';
import { HighlightClipGoneError } from '../errors/highlight-clip-gone.error';
import { HighlightRenderRepository } from '../repositories/highlight-render.repository';
import { highlightRenderUnitInputSchema } from '../schemas/highlight-render.schema';
import type { HighlightCaptionDocument } from '../types/highlight-caption.types';
import type { HighlightClaimedRendition } from '../types/highlight-render-records.types';
import type {
  HighlightPreparedRender,
  HighlightUnitPorts,
} from '../types/highlight-render-ports.types';
import type {
  HighlightCaptionFiles,
  HighlightFrameSize,
  HighlightRenderedResult,
  HighlightRenderUnitInput,
} from '../types/highlight-render.types';
import {
  highlightAssDocument,
  highlightSrtDocument,
} from '../utilities/highlight-caption-ass.utility';
import { highlightCaptionCues } from '../utilities/highlight-caption-timing.utility';
import {
  highlightCutRange,
  highlightRenderGeometry,
} from '../utilities/highlight-render-geometry.utility';
import { HighlightCaptionManager } from './highlight-caption.manager';
import { HighlightRenderOutputManager } from './highlight-render-output.manager';

/**
 * One RENDER unit. Order: claim the rendition (a removed clip is skipped), find the source, prepare
 * the captions, then render inside one fixed charge, so the hold is finalized only when the files
 * exist and released when anything fails. A clip removed while it rendered costs nothing: its files
 * are dropped and the work throws inside the charge. A thrown error is a retry for the engine.
 */
@Injectable()
export class HighlightRenderUnitManager {
  private readonly logger = new Logger(HighlightRenderUnitManager.name);

  constructor(
    private readonly repository: HighlightRenderRepository,
    private readonly captions: HighlightCaptionManager,
    private readonly output: HighlightRenderOutputManager,
    @Optional()
    @Inject(HIGHLIGHT_FENCED_WRITER)
    private readonly writer?: HighlightFencedWriterPort,
    @Optional() @Inject(HIGHLIGHT_CHARGE_PORT) private readonly charge?: ChargePort,
    @Optional()
    @Inject(HIGHLIGHT_MEDIA_WORKSPACE_PORT)
    private readonly workspace?: MediaWorkspacePort,
    @Optional() @Inject(HIGHLIGHT_MEDIA_TOOL_PORT) private readonly tools?: MediaToolPort,
    @Optional() @Inject(HIGHLIGHT_EVENT_PORT) private readonly events?: EventPort,
  ) {}

  async run(
    ctx: StageContext,
    unit: WorkUnit,
    signal: AbortSignal,
    progress: (fraction: number) => void,
  ): Promise<UnitOutcome> {
    const input = highlightRenderUnitInputSchema.safeParse(unit.input);
    if (!input.success) return this.failed(HighlightErrorCode.HIGHLIGHT_RENDER_FAILED);
    const claimed = await this.claim(ctx, input.data);
    if (claimed === null) return this.skipped(input.data.clipId);
    await this.announce(ctx.job.id, input.data, claimed);
    try {
      return await this.render(ctx, input.data, claimed, signal, progress);
    } catch (error: unknown) {
      if (error instanceof HighlightClipGoneError) return this.skipped(input.data.clipId);
      if (
        error instanceof HighlightError &&
        error.code === HighlightErrorCode.HIGHLIGHT_ASSET_MISSING
      ) {
        // The engine rebuilds the source once.
        return { ...this.failed(error.code), rewindTo: HighlightStage.ACQUIRE };
      }
      throw error;
    }
  }

  private async render(
    ctx: StageContext,
    input: HighlightRenderUnitInput,
    claimed: HighlightClaimedRendition,
    signal: AbortSignal,
    progress: (fraction: number) => void,
  ): Promise<UnitOutcome> {
    const { clip, renditionId } = claimed;
    const cut = highlightCutRange(clip.startMs, clip.endMs, ctx.job.durationMs);
    if (cut === null) return this.giveUp(ctx, renditionId);
    const sourcePath = await this.sourcePath(ctx.job.id);
    const info = await this.ports().tools.probeFile(sourcePath, signal);
    if (!info.hasVideo) return this.giveUp(ctx, renditionId);
    const track = await this.captions.captions(ctx, clip, cut, signal);
    if (track.paused !== null) {
      return { kind: HighlightUnitOutcomeKind.PAUSE, reason: track.paused };
    }
    const geometry = highlightRenderGeometry({
      sourceWidth: info.width,
      sourceHeight: info.height,
      sourceFps: info.framesPerSecond,
      aspect: input.aspect,
      maxOutputHeight: ctx.plan.maxOutputHeight,
    });
    return this.charged(ctx, {
      clipId: clip.id,
      renditionId,
      captions: track.captions,
      request: {
        jobId: ctx.job.id,
        renditionId,
        generation: ctx.lease.generation,
        sourcePath,
        cut,
        geometry,
        threads: ctx.policy.ffmpegThreads,
        hasAudio: info.hasAudio,
        ...this.documents(track.captions, input, geometry),
        signal,
        progress,
      },
    });
  }

  /** One hold per rendition: finalized when the files are stored, released when this throws. */
  private async charged(
    ctx: StageContext,
    prepared: HighlightPreparedRender,
  ): Promise<UnitOutcome> {
    const outcome = await this.ports().charge.withFixedCharge(
      {
        idempotencyKey: highlightRenderChargeKey(prepared.renditionId, HIGHLIGHT_RENDER_VERSION),
        jobId: ctx.job.id,
        userId: ctx.job.userId,
        kind: HighlightChargeKind.RENDER,
        units: 1,
        amountMicroUsd: BigInt(ctx.plan.priceMicroUsdPerRendition),
        policyVersion: ctx.job.policyVersion,
        signal: prepared.request.signal,
      },
      () => this.produce(prepared),
    );
    if (outcome.kind === HighlightChargeOutcomeKind.PAUSED) {
      return { kind: HighlightUnitOutcomeKind.PAUSE, reason: outcome.reason };
    }
    const { value } = outcome;
    return {
      kind: HighlightUnitOutcomeKind.DONE,
      result: value,
      degraded: value.captions.translationFailed || value.thumbnailFile === null,
    };
  }

  private async produce(prepared: HighlightPreparedRender): Promise<HighlightRenderedResult> {
    const { request, clipId, renditionId, captions } = prepared;
    const files = await this.output.produce(request);
    if (!(await this.repository.isClipAlive(request.jobId, clipId))) {
      await this.output.discard([files.videoFile, files.thumbnailFile, files.captionsFile]);
      throw new HighlightClipGoneError();
    }
    const { width, height, layout, fps } = request.geometry;
    return {
      kind: HighlightRenderResultKind.RENDERED,
      clipId,
      renditionId,
      ...files,
      width,
      height,
      layout,
      fps,
      captions,
    };
  }

  /** The burned ASS track and the SubRip download: the same cues, wrapped for this shape. */
  private documents(
    captions: HighlightCaptionDocument,
    input: HighlightRenderUnitInput,
    frame: HighlightFrameSize,
  ): HighlightCaptionFiles {
    const cues = highlightCaptionCues(captions.cues, captions.language, input.aspect);
    if (cues.length === 0) return { assDocument: null, srtDocument: null };
    return {
      assDocument: highlightAssDocument({
        cues,
        language: captions.language,
        aspect: input.aspect,
        frame,
      }),
      srtDocument: highlightSrtDocument(cues),
    };
  }

  private claim(
    ctx: StageContext,
    input: HighlightRenderUnitInput,
  ): Promise<HighlightClaimedRendition | null> {
    return this.ports().writer.commit(ctx.lease, (tx) =>
      this.repository.claimRendition(tx, {
        jobId: ctx.job.id,
        clipId: input.clipId,
        aspect: input.aspect,
        renderVersion: HIGHLIGHT_RENDER_VERSION,
      }),
    );
  }

  /** Tells the page to read the clips again. A lost frame never fails a render. */
  private async announce(
    jobId: string,
    input: HighlightRenderUnitInput,
    claimed: HighlightClaimedRendition,
  ): Promise<void> {
    try {
      await this.events?.publish(jobId, {
        type: HighlightEventType.CLIP_UPDATED,
        data: {
          clipId: input.clipId,
          rank: claimed.clip.rank,
          status: HighlightWireClipStatus.RENDERING,
          renditions: [{ aspect: input.aspect, status: HighlightWireRenditionStatus.RENDERING }],
        },
      });
    } catch {
      this.logger.warn(`clip frame not published jobId=${jobId}`);
    }
  }

  /** Throws HighlightError(HIGHLIGHT_ASSET_MISSING) when the source is gone or corrupt. */
  private async sourcePath(jobId: string): Promise<string> {
    const { workspace } = this.ports();
    const asset = await workspace.findAsset(jobId, HighlightAssetKind.SOURCE);
    if (asset === null) throw new HighlightError(HighlightErrorCode.HIGHLIGHT_ASSET_MISSING);
    return workspace.openAsset(asset);
  }

  /** A clip that can never be rendered: no retry. */
  private async giveUp(ctx: StageContext, renditionId: string): Promise<UnitOutcome> {
    const code = HighlightErrorCode.HIGHLIGHT_RENDER_FAILED;
    await this.ports().writer.commit(ctx.lease, (tx) =>
      this.repository.failRendition(tx, renditionId, code),
    );
    return this.failed(code);
  }

  private failed(errorCode: HighlightErrorCode): UnitFailOutcome {
    return { kind: HighlightUnitOutcomeKind.FAIL, errorCode };
  }

  private skipped(clipId: string): UnitOutcome {
    return {
      kind: HighlightUnitOutcomeKind.DONE,
      result: { kind: HighlightRenderResultKind.SKIPPED, clipId },
    };
  }

  private ports(): HighlightUnitPorts {
    const { writer, charge, workspace, tools } = this;
    if (
      writer === undefined ||
      charge === undefined ||
      workspace === undefined ||
      tools === undefined
    ) {
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_RENDER_FAILED);
    }
    return { writer, charge, workspace, tools };
  }
}
