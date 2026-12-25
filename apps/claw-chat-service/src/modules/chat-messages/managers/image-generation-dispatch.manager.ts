import { latestUserTurnText } from '../utilities/quoted-turn.utility';
import { type ImageMaskRefusalCode } from '../../../common/enums';
import { ContentPrecheckSurface } from '../enums/content-precheck-surface.enum';
import { readContentPrecheckRefusal } from '../utilities/content-precheck.utility';
import { type Logger } from '@nestjs/common';
import { AppConfig } from '../../../app/config/app.config';
import type { HttpResponse } from '../../../common/types';
import { buildInterServiceAuthHeader, httpRequest } from '../../../common/utilities';
import { BusinessException } from '../../../common/errors';
import type {
  ImageGenerateRequest,
  ImageGenerateResponse,
  LlmResponse,
} from '../types/execution.types';
import type { AssembledContext } from '../types/context.types';
import { boundImageGenerationPrompt } from '../utilities/image-generation-prompt.utility';
import { buildReferenceImagePrompt } from '../utilities/image-reference-prompt.utility';
import { type AccessControlService } from '../services/access-control.service';
import {
  imageMaskRefusalResponse,
  readImageMaskRefusalCode,
  readImageRefusalMax,
  readMaskFileId,
} from '../utilities/image-mask-refusal.utility';
import { IMAGE_ADDITIONAL_REFERENCES_MAX } from '../constants/image-generation.constants';
import { IMAGE_GENERATION_PLAN_FEATURE } from '../constants/plan-feature-refusal.constants';
import {
  imagePlanRefusalResponse,
  isPlanFeatureDisabledResponse,
} from '../utilities/plan-feature-refusal.utility';
import type { ImagePromptBuilder } from '../types/chat-execution-collaborators.types';

/** The IMAGE_* lane: plan check, reference image and the call to image-service. */
export class ImageGenerationDispatchManager {
  constructor(
    private readonly logger: Logger,
    private readonly accessControlService: AccessControlService,
    private readonly buildImagePromptFromVision: ImagePromptBuilder,
  ) {}

  // If image files are attached:
  // 1. Use vision model to analyze and build a detailed prompt
  // 2. Pass the original image as reference for image-to-image generation
  private async prepareImageReference(
    originalPrompt: string,
    context: AssembledContext,
  ): Promise<{
    prompt: string;
    referenceImageBase64?: string;
    referenceImageMimeType?: string;
    referenceFileId?: string;
    additionalReferences?: NonNullable<ImageGenerateRequest['additionalReferences']>;
  }> {
    const imageFiles = context.fileContents.filter((f) => f.mimeType.startsWith('image/'));
    if (imageFiles.length === 0) {
      this.logger.debug('callImageService: no image files attached — using text prompt only');
      return { prompt: originalPrompt };
    }
    this.logger.log(
      `callImageService: ${String(imageFiles.length)} image files attached — building vision prompt`,
    );
    const description = await this.buildImagePromptFromVision(originalPrompt, context);
    // User's instruction first and verbatim; a failed rewrite sends it alone.
    const prompt = buildReferenceImagePrompt(originalPrompt, description);
    this.logger.debug(`callImageService: vision prompt built — length=${String(prompt.length)}`);
    const firstImage = imageFiles[0];
    if (!firstImage?.content) {
      return { prompt };
    }
    this.logger.debug(
      `callImageService: reference image attached — mimeType=${firstImage.mimeType} base64Len=${String(firstImage.content.length)}`,
    );
    return {
      prompt,
      referenceImageBase64: firstImage.content,
      referenceImageMimeType: firstImage.mimeType,
      // The upload's id, so image-service can re-read the same image on a
      // retry instead of silently regenerating without it.
      referenceFileId: firstImage.id,
      ...this.additionalReferencesOf(imageFiles.slice(1)),
    };
  }

  // A picture edit reads the attached pictures with a paid vision model first, so the user's own request is
  // checked before that: a refusal charges nothing. image-service checks the final prompt again. Without pictures
  // there is no paid step, and its own check is enough.
  private async refusedBeforeVision(
    originalPrompt: string,
    context: AssembledContext,
    userId: string,
  ): Promise<ImageMaskRefusalCode | undefined> {
    const pictures = context.fileContents
      .filter((file) => file.mimeType.startsWith('image/'))
      .flatMap((file) => (file.content ? [{ base64: file.content, mimeType: file.mimeType }] : []))
      .slice(0, IMAGE_ADDITIONAL_REFERENCES_MAX + 1);
    if (pictures.length === 0) return undefined;
    return readContentPrecheckRefusal({
      userId,
      surface: ContentPrecheckSurface.PICTURE,
      texts: [boundImageGenerationPrompt(originalPrompt)],
      pictures,
    });
  }

  // The pictures after the first, as extra references; none when there is nothing to add.
  private additionalReferencesOf(
    rest: AssembledContext['fileContents'],
  ): Pick<ImageGenerateRequest, 'additionalReferences'> {
    const references: NonNullable<ImageGenerateRequest['additionalReferences']> = [];
    for (const file of rest) {
      if (!file.content) continue;
      references.push({ base64: file.content, mimeType: file.mimeType, fileId: file.id });
      if (references.length === IMAGE_ADDITIONAL_REFERENCES_MAX) break;
    }
    return references.length === 0 ? {} : { additionalReferences: references };
  }

  // A refusal image-service answered with, as the translated notice the user
  // sees; undefined for a reply that is neither. Throws for any other non-2xx.
  private imageServiceRefusal(
    response: { status: number; ok: boolean; data: ImageGenerateResponse },
    call: {
      provider: string;
      model: string;
      startTime: number;
      usedFallback: boolean;
      userId: string;
    },
  ): LlmResponse | undefined {
    const { provider, model, startTime, usedFallback, userId } = call;
    if (isPlanFeatureDisabledResponse(response.status, response.data)) {
      // The plan changed between the check above and image-service's own gate.
      this.logger.warn(`callImageService: image-service refused on plan user=${userId}`);
      return imagePlanRefusalResponse(
        IMAGE_GENERATION_PLAN_FEATURE,
        provider,
        model,
        startTime,
        usedFallback,
      );
    }
    const maskRefusal = readImageMaskRefusalCode(response.status, response.data);
    if (maskRefusal !== undefined) {
      // A refused mask, too many pictures or a switch that is off is the user's to fix or
      // wait out: a translated notice, not a failure.
      this.logger.warn(`callImageService: refused code=${maskRefusal} user=${userId}`);
      return imageMaskRefusalResponse(
        maskRefusal,
        provider,
        model,
        startTime,
        usedFallback,
        readImageRefusalMax(response.data),
      );
    }
    if (!response.ok) {
      this.logger.error(
        `callImageService: image service returned error status=${String(response.status)}`,
      );
      throw new BusinessException(
        `Image service returned status ${String(response.status)}`,
        'IMAGE_SERVICE_REQUEST_FAILED',
      );
    }
    return undefined;
  }

  private postImageRequest(
    body: ImageGenerateRequest,
  ): Promise<HttpResponse<ImageGenerateResponse>> {
    const config = AppConfig.get();
    return httpRequest<ImageGenerateResponse>({
      url: `${config.IMAGE_SERVICE_URL}/api/v1/internal/images/generate`,
      method: 'POST',
      // image-service's internal routes are ServiceTokenGuard-protected; without
      // this header every chat image request is refused with 401.
      headers: { Authorization: buildInterServiceAuthHeader() },
      body,
      timeoutMs: config.OLLAMA_GENERATE_TIMEOUT_MS,
    });
  }

  async callImageService(
    provider: string,
    model: string,
    context: AssembledContext,
    startTime: number,
    usedFallback: boolean,
    userId: string,
    isAutoMode?: boolean,
  ): Promise<LlmResponse> {
    this.logger.log(`callImageService: requesting image generation via ${provider}/${model}`);
    // Checked before the vision prompt hop and before image-service, so a free
    // plan spends nothing and gets a translated upgrade notice, not an error
    // (ADR-122). image-service enforces the same gate; this is the clean path.
    if (
      !(await this.accessControlService.hasPlanFeatureFor(userId, IMAGE_GENERATION_PLAN_FEATURE))
    ) {
      this.logger.warn(`callImageService: image generation not on plan user=${userId}`);
      return imagePlanRefusalResponse(
        IMAGE_GENERATION_PLAN_FEATURE,
        provider,
        model,
        startTime,
        usedFallback,
      );
    }
    const config = AppConfig.get();
    const lastUserMsg = [...context.threadMessages].reverse().find((m) => m.role === 'USER');
    // The user's own words, plus any quoted text they asked about (ADR-131).
    // Kept on the generation row as `originalPrompt` whenever the prompt sent
    // upstream differs (pack §79).
    const originalPrompt = latestUserTurnText(context.threadMessages) ?? 'generate an image';
    this.logger.debug(`callImageService: base prompt length=${String(originalPrompt.length)}`);

    const refused = await this.refusedBeforeVision(originalPrompt, context, userId);
    if (refused !== undefined) {
      return imageMaskRefusalResponse(refused, provider, model, startTime, usedFallback);
    }
    const reference = await this.prepareImageReference(originalPrompt, context);
    const { referenceImageBase64, referenceImageMimeType, referenceFileId, additionalReferences } =
      reference;
    const prompt = boundImageGenerationPrompt(reference.prompt);
    const maskFileId = readMaskFileId(lastUserMsg?.metadata);

    this.logger.debug(
      `callImageService: sending request to image service at ${config.IMAGE_SERVICE_URL}`,
    );
    // The turn's ids, so the ImageGeneration row is linked to its thread and
    // user message (these columns were always null). The assistant message is
    // stored from this call's answer, so its id does not exist yet.
    const body: ImageGenerateRequest = {
      prompt,
      provider,
      model,
      userId,
      isAutoMode,
      threadId: lastUserMsg?.threadId,
      userMessageId: lastUserMsg?.id,
      referenceImageBase64,
      referenceImageMimeType,
      referenceFileId,
      ...(additionalReferences === undefined ? {} : { additionalReferences }),
      // The drawn mask rides only with a reference image: image-service
      // refuses a mask with nothing to mask (422 IMAGE_MASK_INVALID).
      ...(referenceFileId === undefined || maskFileId === undefined ? {} : { maskFileId }),
      ...(prompt === originalPrompt
        ? {}
        : { originalPrompt: boundImageGenerationPrompt(originalPrompt) }),
    };
    const response = await this.postImageRequest(body);

    const refusal = this.imageServiceRefusal(response, {
      provider,
      model,
      startTime,
      usedFallback,
      userId,
    });
    if (refusal !== undefined) {
      return refusal;
    }

    const latencyMs = Date.now() - startTime;
    this.logger.log(
      `callImageService: completed — generationId=${response.data.generationId} latencyMs=${String(latencyMs)}`,
    );

    return {
      content: 'Generating image\u2026',
      provider,
      model,
      latencyMs,
      finishReason: 'stop',
      usedFallback,
      imageGenerationId: response.data.generationId,
    };
  }
}
