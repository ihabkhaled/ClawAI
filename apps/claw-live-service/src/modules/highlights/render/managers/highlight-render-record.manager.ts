import { Inject, Injectable, Optional } from '@nestjs/common';
import { HighlightErrorCode } from '@claw/shared-types';

import { HighlightAssetKind, HighlightStage } from '../../../../generated/prisma';
import { HIGHLIGHT_MEDIA_WORKSPACE_PORT } from '../../contracts/constants/highlight-tokens.constants';
import { HighlightError } from '../../contracts/errors/highlight.error';
import type { MediaWorkspacePort } from '../../contracts/ports/highlight-media-workspace.port';
import type { FencedTx } from '../../contracts/types/highlight-stage.types';
import { HIGHLIGHT_RENDERER_VERSION } from '../constants/highlight-render.constants';
import { HighlightRenderRepository } from '../repositories/highlight-render.repository';
import type {
  HighlightRenderedResult,
  HighlightStoredRenderFile,
} from '../types/highlight-render.types';

/**
 * Records a finished rendition inside the engine's fenced transaction: its files become assets, the
 * rendition READY and the caption track is kept on the clip. Clip assets have no expiry of their
 * own (retention expires them with the job). For a clip removed meanwhile, the assets are recorded
 * as already due, so the sweeper removes the files, and nothing else is written.
 */
@Injectable()
export class HighlightRenderRecordManager {
  constructor(
    private readonly repository: HighlightRenderRepository,
    @Optional()
    @Inject(HIGHLIGHT_MEDIA_WORKSPACE_PORT)
    private readonly workspace?: MediaWorkspacePort,
  ) {}

  async record(tx: FencedTx, jobId: string, result: HighlightRenderedResult): Promise<void> {
    const alive = await this.repository.lockLiveClip(tx, jobId, result.clipId);
    const expiresAt = alive ? null : new Date();
    const register = (file: HighlightStoredRenderFile, kind: HighlightAssetKind): Promise<string> =>
      this.register(tx, jobId, file, kind, expiresAt);
    const videoAssetId = await register(result.videoFile, HighlightAssetKind.CLIP_VIDEO);
    const thumbnailAssetId =
      result.thumbnailFile === null
        ? null
        : await register(result.thumbnailFile, HighlightAssetKind.THUMBNAIL);
    const captionsAssetId =
      result.captionsFile === null
        ? null
        : await register(result.captionsFile, HighlightAssetKind.CAPTIONS);
    if (!alive) return;
    await this.repository.markRenditionReady(tx, {
      renditionId: result.renditionId,
      videoAssetId,
      thumbnailAssetId,
      captionsAssetId,
      sizeBytes: BigInt(result.videoFile.bytes),
      durationMs: result.durationMs,
      width: result.width,
      height: result.height,
      spec: {
        rendererVersion: HIGHLIGHT_RENDERER_VERSION,
        layout: result.layout,
        fps: result.fps,
        loudnessNormalized: result.loudnessNormalized,
        captionLanguage: result.captions.cues.length === 0 ? null : result.captions.language,
        captionsTranslated: result.captions.translated,
        captionTranslationFailed: result.captions.translationFailed,
        captionCorrectionFailed: result.captions.correctionFailed === true,
      },
    });
    await this.repository.saveCaptions(tx, result.clipId, result.captions);
  }

  private async register(
    tx: FencedTx,
    jobId: string,
    file: HighlightStoredRenderFile,
    kind: HighlightAssetKind,
    expiresAt: Date | null,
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
      expiresAt,
    });
    return asset.id;
  }
}
