import { HttpStatus, Injectable, Logger } from '@nestjs/common';

import { BusinessException } from '../../../common/errors';
import { NEXT_VENDOR_CODES } from '../constants/video-project-runtime.constants';
import { isVideoCancelledError } from '../../video-generation/utilities/video-cancel.utility';
import { VideoShotService } from '../../video-generation/services/video-shot.service';
import type { VideoSettlement } from '../../video-generation/types/video-generation.types';
import type { VideoShotRequest } from '../../video-generation/types/video-shot.types';
import type { FilmShotOutcome, FilmShotRequest, ShotRunnerPort } from '../types/video-ports.types';

/**
 * The runner's port onto the single-clip seam (VIDEO-SEAM.md). The seam holds the user's credit for one try under a
 * stable key; the hold of a kept clip stays open until the runner has written the clip and then calls `settle`.
 * A vendor that said no is an outcome, not an error; an unexpected error is a failed try.
 */
@Injectable()
export class VideoShotSeamAdapter implements ShotRunnerPort {
  private readonly logger = new Logger(VideoShotSeamAdapter.name);
  /** The open settlements of kept clips of this process, by request id. Gone after a restart (see `settle`). */
  private readonly open = new Map<string, VideoSettlement>();

  constructor(private readonly shots: VideoShotService) {}

  async filmShot(request: FilmShotRequest): Promise<FilmShotOutcome> {
    const seamRequest: VideoShotRequest = {
      // The request id carries the shot, the vendor and the try, so the seam's hold never repeats.
      shotId: request.requestId,
      userId: request.userId,
      provider: request.provider,
      model: request.model,
      prompt: request.prompt,
      durationSeconds: request.seconds,
      aspectRatio: request.shape,
      heightPixels: request.height,
      ...(request.referenceFileIds.length === 0
        ? {}
        : { referenceFileIds: request.referenceFileIds }),
      ...(request.resumeOperationId === null
        ? {}
        : { resumeOperationId: request.resumeOperationId }),
      ...(request.resumeOperationId === null || request.heldSince === null
        ? {}
        : { heldSince: request.heldSince }),
    };
    let operationSeen = request.resumeOperationId !== null;
    try {
      const refusal = this.shots.checkShot(seamRequest);
      if (refusal !== null) return { kind: 'REFUSED', reason: refusal.code };
      const result = await this.shots.runShot(seamRequest, {
        isCancelled: () => request.isCancelled(),
        onHold: (reservationId) => request.onHold(reservationId),
        onOperation: async (operationId) => {
          operationSeen = true;
          await request.onOperation(operationId);
        },
      });
      this.open.set(request.requestId, result.settlement);
      return {
        kind: 'STORED',
        fileId: result.fileId,
        bytes: result.sizeBytes,
        ms: Math.round(result.durationSeconds * 1000),
        sourceHeight: request.height,
        vendorMicroUsd: null,
      };
    } catch (error: unknown) {
      return this.outcomeOf(error, operationSeen);
    }
  }

  async settle(input: {
    requestId: string;
    reservationId: string | null;
    seconds: number;
  }): Promise<void> {
    const settlement = this.open.get(input.requestId);
    if (settlement !== undefined) {
      await this.shots.settleShot(settlement);
      this.open.delete(input.requestId);
      return;
    }
    // A restart lost the measured seconds. The vendor did the work for this kept clip, so the hold is finalized on the
    // asked seconds (never released: that would be a free clip), and once: the meter ignores a second finalize.
    if (input.reservationId !== null) {
      this.logger.warn(
        'a kept clip lost its settlement in a restart; its hold is finalized on the asked seconds',
      );
      await this.shots.finalizeHoldById(input.reservationId, input.seconds);
    }
  }

  /**
   * The judge sent a stored clip back: the user does not pay for it (the platform repeats it and bears the vendor bill).
   * Only a settlement this process still holds can be released; one lost in a restart is left to the credit sweeper,
   * which gives an unsettled hold back after its time to live.
   */
  async release(input: { requestId: string; reservationId: string | null }): Promise<void> {
    const settlement = this.open.get(input.requestId);
    if (settlement === undefined) return;
    await this.shots.releaseShot(settlement);
    this.open.delete(input.requestId);
  }

  private outcomeOf(error: unknown, operationSeen: boolean): FilmShotOutcome {
    if (isVideoCancelledError(error)) {
      return { kind: 'CANCELLED', vendorMayHaveBilled: operationSeen };
    }
    if (error instanceof BusinessException) {
      return NEXT_VENDOR_CODES.includes(error.code) ||
        error.getStatus() === HttpStatus.PAYMENT_REQUIRED
        ? { kind: 'REFUSED', reason: error.code }
        : { kind: 'FAILED', reason: error.code, vendorMayHaveBilled: operationSeen };
    }
    this.logger.warn('a shot failed with an unexpected error');
    return { kind: 'FAILED', reason: 'UNEXPECTED', vendorMayHaveBilled: operationSeen };
  }
}
