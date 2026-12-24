import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import type { VideoMediaIntentPayload } from '@claw/shared-types';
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
import type { HttpResponse } from '../../../common/types';
import type {
  PlannedVideoShot,
  VideoGenerateRequest,
  VideoGenerateResponse,
  VideoTurnIdentity,
  VideoTurnInput,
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
  parsePlannedVideoShot,
} from '../utilities/video-prompt.utility';
import { authoritativeTurnIntent } from '../utilities/turn-intent.utility';
import { asksBeyondOneClip, isTooLongForOneClip } from '../utilities/video-project-need.utility';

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

  async generate(input: VideoTurnInput): Promise<LlmResponse> {
    const { provider, model, startTime, usedFallback, userId } = input;
    const turn: VideoTurnIdentity = { provider, model, startTime, usedFallback };
    // Before the planner hop and before image-service, so a plan without media
    // generation spends nothing and hears why in a sentence, not an error.
    if (!(await this.accessControl.hasPlanFeatureFor(userId, IMAGE_GENERATION_PLAN_FEATURE))) {
      this.logger.warn(`generate: video generation not on plan user=${userId}`);
      return this.refusal(turn);
    }
    return this.makeVideo(input, turn);
  }

  /**
   * One filmed scene that fits one vendor clip is one clip of exactly the asked seconds and size. A project (only
   * when the admin has them on) is for a voice over, music, a drawn look, several scenes, or more seconds than one
   * clip holds; the scenes are read by the planner model and the length is judged by image-service's own limits.
   */
  private async makeVideo(input: VideoTurnInput, turn: VideoTurnIdentity): Promise<LlmResponse> {
    const media = authoritativeTurnIntent(input.context.turnIntent)?.media;
    const beyond = asksBeyondOneClip(media);
    if (beyond) {
      const project = await this.projects.dispatch(input);
      if (project !== undefined) return project;
    }
    const userText = latestUserTurnText(input.context.threadMessages) ?? 'a short video';
    const shot = await this.planShot(userText, input.context);
    if (!beyond && shot.severalScenes) {
      const project = await this.projects.dispatch(input);
      if (project !== undefined) return project;
    }
    const body = this.buildRequest(input, userText, shot.prompt, media);
    const response = await httpRequest<VideoGenerateResponse>({
      url: `${AppConfig.get().IMAGE_SERVICE_URL}/api/v1/internal/videos/generate`,
      method: 'POST',
      headers: { Authorization: buildInterServiceAuthHeader() },
      body,
      timeoutMs: VIDEO_SERVICE_TIMEOUT_MS,
    });
    const projectUntried = !beyond && !shot.severalScenes;
    if (
      projectUntried &&
      isTooLongForOneClip(response.status, response.data, body.durationSeconds)
    ) {
      const project = await this.projects.dispatch(input);
      if (project !== undefined) return project;
    }
    return this.answerFor(response, turn, body);
  }

  /**
   * The asked length, shape and size exactly as written (never clamped), else as the router read them in a
   * language the text reader has no words for. image-service holds the model's limits and the admin's, and
   * answers a request outside them in words.
   */
  private buildRequest(
    input: VideoTurnInput,
    originalPrompt: string,
    prompt: string,
    media: VideoMediaIntentPayload | undefined,
  ): VideoGenerateRequest {
    const { provider, model, context, userId, isAutoMode } = input;
    const sourceFileId = firstSourceImageId(context);
    const asked = readVideoRequest(originalPrompt);
    const seconds = asked.requestedSeconds ?? media?.seconds;
    const height = asked.requestedHeight ?? media?.height;
    const lastUser = [...context.threadMessages].reverse().find((m) => m.role === 'USER');
    const boundOriginal = boundVideoPrompt(originalPrompt);
    return {
      prompt,
      provider,
      model,
      userId,
      isAutoMode,
      ...(seconds === undefined ? {} : { durationSeconds: seconds }),
      aspectRatio: asked.shape ?? media?.shape ?? DEFAULT_VIDEO_ASPECT_RATIO,
      ...(height === undefined ? {} : { heightPixels: height }),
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

  /** The planner's shot description and scene reading; with no answer, the user's own words as one scene. */
  private async planShot(userText: string, context: AssembledContext): Promise<PlannedVideoShot> {
    const planned = await this.planner.askPlanner(
      buildVideoPlannerPrompt(userText, context, firstSourceImageId(context) !== undefined),
      VIDEO_PLANNER_MAX_OUTPUT_TOKENS,
      parsePlannedVideoShot,
    );
    if (planned === null) {
      this.logger.warn('planShot: no planner answer, using the user words as one scene');
      return { prompt: boundVideoPrompt(userText), severalScenes: false };
    }
    return { ...planned, prompt: boundVideoPrompt(planned.prompt) };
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
