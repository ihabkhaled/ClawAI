import { Inject, Injectable, Logger } from '@nestjs/common';
import { PaygMeter } from '@claw/shared-entitlements';

import { PLAN_LIMIT_FAILURE_CODE } from '../../../common/constants/plan-limit.constants';
import { BusinessException } from '../../../common/errors';
import { CONTENT_SAFETY_PORT } from '../../content-safety/constants/content-safety.constants';
import {
  ContentSafetyNoAnswerPolicy,
  ContentSafetySurface,
} from '../../content-safety/enums/content-safety.enums';
import type { ContentSafetyPort } from '../../content-safety/types/content-safety.types';
import { ImageExecutionManager } from '../../image-generation/managers/image-execution.manager';
import type { ImageSettlement } from '../../image-generation/types/image-generation.types';
import { abandonedHold } from '../../image-generation/utilities/image-settlement.utility';
import {
  PICTURE_HOLD_PREFIX,
  PICTURE_SIZES,
  VIDEO_PICTURE_MODEL,
  VIDEO_PICTURE_PROVIDER,
} from '../constants/video-project-runtime.constants';
import type { PictureMakerPort, PictureOutcome } from '../types/video-ports.types';

/**
 * The picture of a drawn scene, made by the image module's own execution path: it takes the hold under
 * `video-picture:<row id>`, calls the vendor and stores the file through file-service (which scans it). A failed
 * call or store releases the hold there, so a picture nobody got is never paid. The content check runs first.
 */
@Injectable()
export class VideoPictureMakerAdapter implements PictureMakerPort {
  private readonly logger = new Logger(VideoPictureMakerAdapter.name);
  private readonly open = new Map<string, ImageSettlement>();

  constructor(
    private readonly execution: ImageExecutionManager,
    @Inject(CONTENT_SAFETY_PORT) private readonly safety: ContentSafetyPort,
    private readonly payg: PaygMeter,
  ) {}

  async make(request: Parameters<PictureMakerPort['make']>[0]): Promise<PictureOutcome> {
    try {
      await this.safety.assertAllowed({
        surface: ContentSafetySurface.PICTURE,
        userId: request.userId,
        requestId: request.requestId,
        texts: [request.prompt],
        pictures: [],
        onNoAnswer: ContentSafetyNoAnswerPolicy.CONTINUE,
      });
      const result = await this.execution.execute({
        prompt: request.prompt,
        provider: VIDEO_PICTURE_PROVIDER,
        model: VIDEO_PICTURE_MODEL,
        userId: request.userId,
        generationId: request.requestId,
        requestId: `${PICTURE_HOLD_PREFIX}${request.requestId}`,
        ...PICTURE_SIZES[request.shape],
        isCancelled: () => request.isCancelled(),
        onHoldReserved: (reservationId) => request.onHold(reservationId),
      });
      if (result.settlement !== undefined) this.open.set(request.requestId, result.settlement);
      return { kind: 'MADE', fileId: result.fileId, bytes: 0 };
    } catch (error: unknown) {
      this.logger.warn('a scene picture could not be made; the scene is drawn without it');
      const limit = error instanceof BusinessException && error.code === PLAN_LIMIT_FAILURE_CODE;
      return { kind: 'UNAVAILABLE', reason: limit ? PLAN_LIMIT_FAILURE_CODE : 'PICTURE_FAILED' };
    }
  }

  async settle(input: { requestId: string; reservationId: string | null }): Promise<void> {
    const settlement = this.open.get(input.requestId);
    if (settlement !== undefined) {
      await this.execution.settle(settlement);
      this.open.delete(input.requestId);
      return;
    }
    // A restart lost the settlement of a kept picture: one picture is finalized, never released.
    if (input.reservationId !== null) {
      await this.payg.finalize(
        abandonedHold(input.reservationId),
        { promptTokens: 0, completionTokens: 0, cachedPromptTokens: 0, reasoningTokens: 0 },
        { toolCalls: 0, imageUnits: 1 },
      );
    }
  }

  async release(requestId: string, reservationId: string | null): Promise<void> {
    const settlement = this.open.get(requestId);
    if (settlement !== undefined) {
      await this.execution.releaseUnpersisted(settlement);
      this.open.delete(requestId);
      return;
    }
    if (reservationId !== null) await this.execution.releaseAbandoned(reservationId, requestId);
  }
}
