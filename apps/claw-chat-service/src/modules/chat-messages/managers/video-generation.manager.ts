import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { readVideoRequest } from '@claw/shared-utilities';

import { AppConfig } from '../../../app/config/app.config';
import { BusinessException } from '../../../common/errors';
import { buildInterServiceAuthHeader, httpRequest } from '../../../common/utilities';
import { IMAGE_GENERATION_PLAN_FEATURE } from '../constants/plan-feature-refusal.constants';
import {
  DEFAULT_VIDEO_ASPECT_RATIO,
  VIDEO_PLAN_REFUSAL_TEXT,
  VIDEO_PLANNER_MAX_OUTPUT_TOKENS,
  VIDEO_SERVICE_TIMEOUT_MS,
} from '../constants/video-generation.constants';
import { VideoProjectDispatchManager } from './video-project-dispatch.manager';
import { AccessControlService } from '../services/access-control.service';
import { ResearchGateService } from '../services/research-gate.service';
import type { AssembledContext } from '../types/context.types';
import type { LlmResponse } from '../types/execution.types';
import type { DirectorModelAsk } from '../types/video-project-dispatch.types';
import type { HttpResponse } from '../../../common/types';
import type {
  VideoGenerateRequest,
  VideoGenerateResponse,
  VideoTurnIdentity,
} from '../types/video-generation.types';
import { isPlanFeatureDisabledResponse } from '../utilities/plan-feature-refusal.utility';
import { isVideoRequestRefusal } from '../utilities/video-request-refusal.utility';
import {
  imageMaskRefusalResponse,
  readImageMaskRefusalCode,
} from '../utilities/image-mask-refusal.utility';
import { latestUserTurnText } from '../utilities/quoted-turn.utility';
import {
  boundVideoPrompt,
  buildVideoPlannerPrompt,
  firstSourceImageId,
  parsePlannedVideoPrompt,
} from '../utilities/video-prompt.utility';

/**
 * Turns a chat request into a video generation (ADR-137).
 *
 * "Smart" in the same sense image generation is, and one step further: a planner
 * model rewrites the user's words into a focused shot description using the recent
 * conversation, any page facts research produced, and (for a request about the app
 * itself) the platform background. If no planner answers, the user's own words go
 * through unchanged, so a planner outage never blocks a video. The provider work,
 * PAYG hold and storage all live in image-service; this only dispatches and returns
 * the generation id the message card polls.
 */
@Injectable()
export class VideoGenerationManager {
  private readonly logger = new Logger(VideoGenerationManager.name);

  constructor(
    private readonly accessControl: AccessControlService,
    private readonly planner: ResearchGateService,
    private readonly projects: VideoProjectDispatchManager,
  ) {}

  async generate(input: {
    provider: string;
    model: string;
    context: AssembledContext;
    startTime: number;
    usedFallback: boolean;
    userId: string;
    isAutoMode: boolean;
    /** The user's own chat model as the storyboard writer (rule 59: same call for every model). */
    directorModel?: DirectorModelAsk;
  }): Promise<LlmResponse> {
    const { provider, model, context, startTime, usedFallback, userId, directorModel } = input;
    const turn: VideoTurnIdentity = { provider, model, startTime, usedFallback };
    // Before the planner hop and before image-service, so a plan without media
    // generation spends nothing and hears why in a sentence, not an error.
    if (!(await this.accessControl.hasPlanFeatureFor(userId, IMAGE_GENERATION_PLAN_FEATURE))) {
      this.logger.warn(`generate: video generation not on plan user=${userId}`);
      return this.refusal(turn);
    }
    // A model-decided "make a video" turn becomes a multi-shot project when the admin has them on.
    const project = await this.projects.dispatch({
      provider,
      model,
      context,
      startTime,
      usedFallback,
      userId,
      ...(directorModel === undefined ? {} : { directorModel }),
    });
    if (project !== undefined) return project;
    const body = await this.buildRequest(input);
    const response = await httpRequest<VideoGenerateResponse>({
      url: `${AppConfig.get().IMAGE_SERVICE_URL}/api/v1/internal/videos/generate`,
      method: 'POST',
      headers: { Authorization: buildInterServiceAuthHeader() },
      body,
      timeoutMs: VIDEO_SERVICE_TIMEOUT_MS,
    });
    return this.answerFor(response, turn, body);
  }

  /**
   * The asked length, shape and size exactly as written (never clamped); image-service holds the model's
   * limits and the admin's, and answers a request outside them in words.
   */
  private async buildRequest(input: {
    provider: string;
    model: string;
    context: AssembledContext;
    userId: string;
    isAutoMode: boolean;
  }): Promise<VideoGenerateRequest> {
    const { provider, model, context, userId, isAutoMode } = input;
    const originalPrompt = latestUserTurnText(context.threadMessages) ?? 'a short video';
    const sourceFileId = firstSourceImageId(context);
    const prompt = await this.planPrompt(originalPrompt, context, sourceFileId !== undefined);
    const asked = readVideoRequest(originalPrompt);
    const lastUser = [...context.threadMessages].reverse().find((m) => m.role === 'USER');
    const boundOriginal = boundVideoPrompt(originalPrompt);
    return {
      prompt,
      provider,
      model,
      userId,
      isAutoMode,
      ...(asked.requestedSeconds === undefined ? {} : { durationSeconds: asked.requestedSeconds }),
      aspectRatio: asked.shape ?? DEFAULT_VIDEO_ASPECT_RATIO,
      ...(asked.requestedHeight === undefined ? {} : { heightPixels: asked.requestedHeight }),
      threadId: lastUser?.threadId,
      userMessageId: lastUser?.id,
      ...(sourceFileId === undefined ? {} : { sourceFileId }),
      ...(prompt === boundOriginal ? {} : { originalPrompt: boundOriginal }),
    };
  }

  /** Maps image-service's answer to the chat reply: a refusal in words, a translated notice, an error or the started clip. */
  private answerFor(
    response: HttpResponse<VideoGenerateResponse>,
    turn: VideoTurnIdentity,
    body: VideoGenerateRequest,
  ): LlmResponse {
    const { provider, model, startTime, usedFallback } = turn;
    if (isPlanFeatureDisabledResponse(response.status, response.data)) {
      // The plan changed between the check above and image-service's own gate.
      return this.refusal(turn);
    }
    const contentRefusal = readImageMaskRefusalCode(response.status, response.data);
    if (contentRefusal !== undefined) {
      // The content check refused the clip (or could not answer): a translated notice, nothing started or charged.
      this.logger.warn(`generate: video refused by the content check code=${contentRefusal}`);
      return imageMaskRefusalResponse(contentRefusal, provider, model, startTime, usedFallback);
    }
    if (isVideoRequestRefusal(response.status, response.data)) {
      this.logger.log(`generate: video request refused in words code=${response.data.code}`);
      return this.refusal(turn, response.data.message);
    }
    if (!response.ok) {
      this.logger.error(`generate: image-service returned status=${String(response.status)}`);
      throw new BusinessException(
        `Video service returned status ${String(response.status)}`,
        'VIDEO_SERVICE_REQUEST_FAILED',
        response.status === Number(HttpStatus.PAYMENT_REQUIRED)
          ? HttpStatus.PAYMENT_REQUIRED
          : HttpStatus.BAD_GATEWAY,
      );
    }
    this.logger.log(
      `generate: dispatched generationId=${response.data.generationId} provider=${provider} model=${model} seconds=${String(body.durationSeconds ?? 'default')} imageToVideo=${String(body.sourceFileId !== undefined)}`,
    );
    return {
      content: 'Generating video…',
      provider,
      model,
      latencyMs: Date.now() - startTime,
      finishReason: 'stop',
      usedFallback,
      videoGenerationId: response.data.generationId,
    };
  }

  /** The planner's shot description, or the user's own words when none answers. */
  private async planPrompt(
    userText: string,
    context: AssembledContext,
    hasSourceImage: boolean,
  ): Promise<string> {
    const planned = await this.planner.askPlanner(
      buildVideoPlannerPrompt(userText, context, hasSourceImage),
      VIDEO_PLANNER_MAX_OUTPUT_TOKENS,
      parsePlannedVideoPrompt,
    );
    if (planned === null) {
      this.logger.warn('planPrompt: no planner answer, using the user words');
      return boundVideoPrompt(userText);
    }
    return boundVideoPrompt(planned);
  }

  private refusal(turn: VideoTurnIdentity, content: string = VIDEO_PLAN_REFUSAL_TEXT): LlmResponse {
    return {
      content,
      provider: turn.provider,
      model: turn.model,
      latencyMs: Date.now() - turn.startTime,
      finishReason: 'stop',
      usedFallback: turn.usedFallback,
    };
  }
}
