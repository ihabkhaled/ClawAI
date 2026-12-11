import {
  HighlightClipFraming,
  HighlightErrorCode,
  HighlightRenditionAspect,
} from '@claw/shared-types';
import { Inject, Injectable, Optional } from '@nestjs/common';

import {
  HighlightAssetKind,
  HighlightRenditionStatus,
  HighlightStage,
} from '../../../../generated/prisma';
import {
  HIGHLIGHT_MEDIA_TOOL_PORT,
  HIGHLIGHT_MEDIA_WORKSPACE_PORT,
  HIGHLIGHT_POLICY_PORT,
} from '../../contracts/constants/highlight-tokens.constants';
import { HighlightError } from '../../contracts/errors/highlight.error';
import type { MediaToolPort } from '../../contracts/ports/highlight-media-tool.port';
import type { MediaWorkspacePort } from '../../contracts/ports/highlight-media-workspace.port';
import type { HighlightPolicyPort } from '../../contracts/ports/highlight-policy.port';
import type { FencedTx } from '../../contracts/types/highlight-stage.types';
import { toEnumMember } from '../../contracts/utilities/highlight-enum.utility';
import { HIGHLIGHT_RENDERER_VERSION } from '../constants/highlight-render.constants';
import { HighlightClipGoneError } from '../errors/highlight-clip-gone.error';
import { HighlightClipEditQueueRepository } from '../repositories/highlight-clip-edit-queue.repository';
import { HighlightRenderRepository } from '../repositories/highlight-render.repository';
import type {
  HighlightClaimedEdit,
  HighlightEditResult,
  HighlightEditTarget,
} from '../types/highlight-clip-edit.types';
import type { HighlightStoredRenderFile } from '../types/highlight-render.types';
import { highlightCaptionFiles } from '../utilities/highlight-caption-files.utility';
import { highlightEditCaptions } from '../utilities/highlight-edit-captions.utility';
import {
  highlightCutRange,
  highlightRenderGeometry,
} from '../utilities/highlight-render-geometry.utility';
import { HighlightRenderOutputManager } from './highlight-render-output.manager';

/**
 * Renders one re-cut from the job's kept source and records it as a new rendition of the clip (its id
 * is the edit's id). No model call and no charge. The clip's first renditions and captions are never
 * touched, so a failed re-cut loses nothing.
 */
@Injectable()
export class HighlightClipEditManager {
  constructor(
    private readonly queue: HighlightClipEditQueueRepository,
    private readonly repository: HighlightRenderRepository,
    private readonly output: HighlightRenderOutputManager,
    @Optional()
    @Inject(HIGHLIGHT_MEDIA_WORKSPACE_PORT)
    private readonly workspace?: MediaWorkspacePort,
    @Optional() @Inject(HIGHLIGHT_MEDIA_TOOL_PORT) private readonly tools?: MediaToolPort,
    @Optional() @Inject(HIGHLIGHT_POLICY_PORT) private readonly policy?: HighlightPolicyPort,
  ) {}

  /** Whether every port a re-cut needs exists in this process. */
  isReady(): boolean {
    return Boolean(this.workspace && this.tools && this.policy);
  }

  /** Throws HighlightError for what went wrong; nothing is recorded then. */
  async run(edit: HighlightClaimedEdit, signal: AbortSignal): Promise<void> {
    const clip = await this.queue.findTarget(edit, new Date());
    if (clip === null) throw new HighlightError(HighlightErrorCode.HIGHLIGHT_CLIP_NOT_READY);
    const result = await this.render(edit, clip, signal);
    const { videoFile, thumbnailFile, captionsFile } = result.files;
    try {
      await this.record(edit, result);
    } catch (error: unknown) {
      await this.output.discard([videoFile, thumbnailFile, captionsFile]);
      if (error instanceof HighlightClipGoneError) {
        throw new HighlightError(HighlightErrorCode.HIGHLIGHT_CLIP_NOT_READY);
      }
      throw error;
    }
  }

  private async render(
    edit: HighlightClaimedEdit,
    clip: HighlightEditTarget,
    signal: AbortSignal,
  ): Promise<HighlightEditResult> {
    const { tools, workspace, policy } = this;
    const aspect = toEnumMember(HighlightRenditionAspect, edit.aspect);
    const cut = highlightCutRange(edit.startMs, edit.endMs, clip.job.durationMs);
    if (!tools || !workspace || !policy || aspect === null || cut === null) {
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_RENDER_FAILED);
    }
    const asset = await workspace.findAsset(edit.jobId, HighlightAssetKind.SOURCE);
    if (asset === null) throw new HighlightError(HighlightErrorCode.HIGHLIGHT_SOURCE_EXPIRED);
    const sourcePath = await workspace.openAsset(asset);
    const info = await tools.probeFile(sourcePath, signal);
    const { config } = await policy.byVersion(clip.job.policyVersion);
    const geometry = highlightRenderGeometry({
      sourceWidth: info.width,
      sourceHeight: info.height,
      sourceFps: info.framesPerSecond,
      aspect,
      framing: toEnumMember(HighlightClipFraming, edit.framing) ?? HighlightClipFraming.FIT,
      maxOutputHeight: policy.planPolicy(config, clip.job.planSlug).maxOutputHeight,
    });
    const track = highlightEditCaptions({
      stored: clip.captions,
      originalStartMs: clip.startMs,
      cut,
      lines: await this.repository.listTranscript(edit.jobId, cut),
      outputLanguage: clip.job.outputLanguage,
    });
    const documents = highlightCaptionFiles(track, aspect, geometry);
    // Captions off: nothing is burned in; the SubRip download stays.
    const assDocument = edit.captions ? documents.assDocument : null;
    const files = await this.output.produce({
      jobId: edit.jobId,
      renditionId: edit.id,
      generation: edit.generation,
      sourcePath,
      cut,
      geometry,
      threads: config.ffmpegThreads,
      hasAudio: info.hasAudio,
      assDocument,
      srtDocument: documents.srtDocument,
      signal,
      progress: () => null,
    });
    const { width, height, layout, fps } = geometry;
    return {
      files,
      width,
      height,
      layout,
      fps,
      captionLanguage: assDocument === null ? null : track.language,
    };
  }

  /** All or nothing, behind the claim's fence and the clip's row lock. */
  private async record(edit: HighlightClaimedEdit, result: HighlightEditResult): Promise<void> {
    const { files } = result;
    await this.queue.transaction(async (tx) => {
      const held = await this.queue.markReady(tx, edit);
      if (!held || !(await this.repository.lockLiveClip(tx, edit.jobId, edit.clipId))) {
        throw new HighlightClipGoneError();
      }
      const videoAssetId = await this.register(
        tx,
        edit.jobId,
        files.videoFile,
        HighlightAssetKind.CLIP_VIDEO,
      );
      const thumbnailAssetId =
        files.thumbnailFile === null
          ? null
          : await this.register(tx, edit.jobId, files.thumbnailFile, HighlightAssetKind.THUMBNAIL);
      const captionsAssetId =
        files.captionsFile === null
          ? null
          : await this.register(tx, edit.jobId, files.captionsFile, HighlightAssetKind.CAPTIONS);
      await this.repository.createReadyRendition(tx, {
        id: edit.id,
        clipId: edit.clipId,
        aspect: edit.aspect,
        renderVersion: edit.renderVersion,
        status: HighlightRenditionStatus.READY,
        videoAssetId,
        thumbnailAssetId,
        captionsAssetId,
        sizeBytes: BigInt(files.videoFile.bytes),
        durationMs: files.durationMs,
        width: result.width,
        height: result.height,
        spec: {
          rendererVersion: HIGHLIGHT_RENDERER_VERSION,
          layout: result.layout,
          fps: result.fps,
          loudnessNormalized: files.loudnessNormalized,
          captionLanguage: result.captionLanguage,
          startMs: edit.startMs,
          endMs: edit.endMs,
        },
      });
    });
  }

  private async register(
    tx: FencedTx,
    jobId: string,
    file: HighlightStoredRenderFile,
    kind: HighlightAssetKind,
  ): Promise<string> {
    if (this.workspace === undefined) {
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_RENDER_FAILED);
    }
    const asset = await this.workspace.registerAsset(tx, {
      jobId,
      kind,
      relativePath: file.relativePath,
      bytes: BigInt(file.bytes),
      sha256: file.sha256,
      producerStage: HighlightStage.RENDER,
      expiresAt: null,
    });
    return asset.id;
  }
}
