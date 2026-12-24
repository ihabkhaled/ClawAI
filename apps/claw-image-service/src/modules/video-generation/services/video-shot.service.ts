import { HttpStatus, Injectable } from '@nestjs/common';

import { BusinessException } from '../../../common/errors';
import { VIDEO_MIME_TYPE } from '../constants/video-generation.constants';
import { VideoExecutionManager } from '../managers/video-execution.manager';
import { VideoProviderRegistryManager } from '../managers/video-provider-registry.manager';
import { VideoSourceImageManager } from '../managers/video-source-image.manager';
import type { VideoSettlement, VideoSourceImage } from '../types/video-generation.types';
import type {
  VideoShotHooks,
  VideoShotLimits,
  VideoShotRefusal,
  VideoShotRequest,
  VideoShotResult,
} from '../types/video-shot.types';
import { VideoLimitsService } from './video-limits.service';

/**
 * The seam the multi-shot project runner calls (see VIDEO-SEAM.md): one clip from one vendor,
 * start, poll, store. It writes no `VideoGeneration` row and chooses no fallback vendor; the runner
 * owns the shot row, the vendor order and the project money. The shot id is the idempotency key of
 * the credit hold (`video-shot:<shotId>`), and the vendor job id is handed back at once through
 * `onOperation`, so a restart that passes it as `resumeOperationId` only polls and never buys twice.
 */
@Injectable()
export class VideoShotService {
  constructor(
    private readonly execution: VideoExecutionManager,
    private readonly limits: VideoLimitsService,
    private readonly registry: VideoProviderRegistryManager,
    private readonly sourceImages: VideoSourceImageManager,
  ) {}

  /** Sync, no I/O. What a model can do at a size. */
  describeModel(provider: string, model: string, heightPixels?: number): VideoShotLimits {
    return this.limits.describe(provider, model, heightPixels);
  }

  /** Sync, no I/O, no money. The refusal in words, or null when the shot can go. */
  checkShot(request: VideoShotRequest): VideoShotRefusal | null {
    return this.limits.check(request);
  }

  async runShot(request: VideoShotRequest, hooks: VideoShotHooks): Promise<VideoShotResult> {
    this.registry.resolve(request.provider);
    const refusal = this.checkShot(request);
    if (refusal !== null) {
      throw new BusinessException(refusal.message, refusal.code, HttpStatus.BAD_REQUEST);
    }
    // Before the hold: a picture that is not the user's costs nothing and reaches no vendor.
    const images =
      request.resumeOperationId === undefined ? await this.loadImages(request) : undefined;
    const result = await this.execution.execute({
      generationId: request.shotId,
      requestId: `video-shot:${request.shotId}`,
      userId: request.userId,
      provider: request.provider,
      model: request.model,
      prompt: request.prompt,
      durationSeconds: request.durationSeconds,
      aspectRatio: request.aspectRatio,
      heightPixels: request.heightPixels,
      ...(images?.source === undefined ? {} : { sourceImage: images.source }),
      ...(images === undefined || images.references.length === 0
        ? {}
        : { referenceImages: images.references }),
      ...(request.resumeOperationId === undefined
        ? {}
        : { resumeOperationId: request.resumeOperationId }),
      ...(request.heldSince === undefined ? {} : { heldSince: request.heldSince }),
      isCancelled: hooks.isCancelled,
      onOperation: hooks.onOperation,
      onHoldReserved: hooks.onHold,
    });
    return {
      fileId: result.fileId,
      sizeBytes: result.sizeBytes,
      mimeType: VIDEO_MIME_TYPE,
      durationSeconds: result.durationSeconds,
      latencyMs: result.latencyMs,
      priceKey: result.priceKey,
      settlement: result.settlement,
    };
  }

  /** Books the clip on the measured seconds. */
  settleShot(settlement: VideoSettlement): Promise<void> {
    return this.execution.settle(settlement);
  }

  /**
   * The runner cannot keep a clip the vendor made. The vendor billed the job whatever happens to the
   * clip, so the hold is FINALIZED on its seconds, never released (a released hold is never charged later).
   */
  releaseShot(settlement: VideoSettlement): Promise<void> {
    return this.execution.settle(settlement);
  }

  /** The vendor had the job but the settlement is gone (a restart): finalize on the asked seconds. */
  finalizeHoldById(reservationId: string, askedSeconds: number): Promise<void> {
    return this.execution.settleAbandoned(reservationId, askedSeconds);
  }

  /** Gives a hold back by its id alone, ONLY for a shot the vendor never accepted; safe to call twice. */
  releaseHoldById(reservationId: string): Promise<void> {
    return this.execution.releaseAbandoned(reservationId, 'shot');
  }

  private async loadImages(
    request: VideoShotRequest,
  ): Promise<{ source?: VideoSourceImage; references: VideoSourceImage[] }> {
    const source =
      request.sourceFileId === undefined
        ? undefined
        : await this.sourceImages.load(request.sourceFileId, request.userId);
    const references: VideoSourceImage[] = [];
    for (const fileId of request.referenceFileIds ?? []) {
      references.push(await this.sourceImages.load(fileId, request.userId));
    }
    return { ...(source === undefined ? {} : { source }), references };
  }
}
