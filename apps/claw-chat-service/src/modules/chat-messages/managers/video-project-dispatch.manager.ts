import { randomUUID } from 'node:crypto';

import { Injectable, Logger } from '@nestjs/common';
import { readVideoLength } from '@claw/shared-utilities';

import { AppConfig } from '../../../app/config/app.config';
import { buildInterServiceAuthHeader, httpRequest } from '../../../common/utilities';
import {
  type DirectorComplete,
  DirectorFailure,
  type DirectorRequest,
  type Storyboard,
  StoryboardKind,
  StoryboardShape,
  writeStoryboard,
} from '../../video-director';
import { FILM_SHOT_MIN_SECONDS } from '../../video-director/constants/video-director.constants';
import type { VideoProjectReplyKey } from '../../video-director/types/video-project-replies.types';
import { MEDIA_READ_TIMEOUT_MS } from '../constants/media-tools.constants';
import {
  VIDEO_PROJECT_DEFAULT_SHAPE,
  VIDEO_PROJECT_DEFAULT_STYLE,
  VIDEO_PROJECT_INTERNAL_PATH,
  VIDEO_PROJECT_MOTION_FPS,
  VIDEO_PROJECT_MOTION_HEIGHTS,
  VIDEO_PROJECT_PROMPT_CARD_CHARS,
  VIDEO_PROJECT_REFUSAL_REPLY,
} from '../constants/video-project-dispatch.constants';
import { VIDEO_SERVICE_TIMEOUT_MS } from '../constants/video-generation.constants';
import { MediaGenerationState } from '../enums/media-generation-state.enum';
import { MediaKind } from '../enums/media-kind.enum';
import { VideoProjectLookKind } from '../enums/video-project-look.enum';
import { ResearchGateService } from '../services/research-gate.service';
import type { AssembledContext } from '../types/context.types';
import type { LlmResponse } from '../types/execution.types';
import type {
  MediaGenerationRef,
  MediaToolArgs,
  VideoToolProject,
} from '../types/media-tools.types';
import type { FittedStoryboard } from '../types/video-storyboard-length.types';
import type {
  VideoProjectAttempt,
  VideoProjectCreateAnswer,
  VideoProjectCreateOutcome,
  VideoProjectDispatchInput,
  VideoProjectLimitsAnswer,
  VideoProjectRefusal,
  VideoProjectTurn,
} from '../types/video-project-dispatch.types';
import {
  imageMaskRefusalResponse,
  readImageMaskRefusalCode,
} from '../utilities/image-mask-refusal.utility';
import { harnessLanguageOf } from '../utilities/harness-language.utility';
import { linkReplyLocale } from '../utilities/link-file-reply.utility';
import { latestUserTurnText } from '../utilities/quoted-turn.utility';
import { authoritativeTurnIntent } from '../utilities/turn-intent.utility';
import { toolCallNeedsProject } from '../utilities/video-project-need.utility';
import {
  videoLengthNote,
  videoProjectReply,
  videoToolProject,
} from '../utilities/video-project-reply.utility';
import { fitStoryboardSeconds } from '../utilities/video-storyboard-length.utility';

/**
 * "Make a video about X" in chat: a model-decided VIDEO turn becomes a video project (storyboard, price
 * quote, Start card) in image-service. Everything a project needs is decided there; this writes the story
 * with the admin's planner models, hands it over, and says in the user's language what happened. It never
 * touches money, and it answers `undefined` whenever projects are off or unreachable so the single clip
 * path runs as before.
 */
@Injectable()
export class VideoProjectDispatchManager {
  private readonly logger = new Logger(VideoProjectDispatchManager.name);

  constructor(private readonly planner: ResearchGateService) {}

  async dispatch(input: VideoProjectDispatchInput): Promise<LlmResponse | undefined> {
    const turn = await this.openTurn(input);
    if (turn === undefined) return undefined;
    if (turn.seconds > turn.limits.defaults.maxSeconds) {
      return this.answer(input, this.say(turn, 'tooLong'));
    }
    return this.planAcrossLooks(turn);
  }

  /**
   * The same decision for a chat model that called `generate_video` itself: a project instead of the clip when one
   * clip cannot answer, at most one per answer. `undefined` = make the clip (also while projects are off).
   */
  async fromToolCall(
    context: AssembledContext,
    args: MediaToolArgs,
    made: readonly MediaGenerationRef[],
  ): Promise<VideoToolProject | undefined> {
    if (!toolCallNeedsProject(args, context)) return undefined;
    if (made.some((ref) => ref.kind === MediaKind.VIDEO_PROJECT)) {
      return videoToolProject('The whole video is already planned as one project.', []);
    }
    const answer = await this.dispatch({
      // Only names the answer object; no model is billed under them.
      provider: '',
      model: '',
      context,
      startTime: Date.now(),
      usedFallback: false,
      userId: context.userId,
    });
    if (answer === undefined) return undefined;
    const refusal = answer.imageMaskRefusal?.code;
    return {
      ...videoToolProject(answer.content, answer.mediaGenerations ?? []),
      ...(refusal === undefined ? {} : { contentRefusal: refusal }),
    };
  }

  /** The turn, or `undefined` when it is not a video-project turn (the single clip path runs). */
  private async openTurn(input: VideoProjectDispatchInput): Promise<VideoProjectTurn | undefined> {
    const intent = authoritativeTurnIntent(input.context.turnIntent);
    if (intent?.kind !== 'VIDEO') return undefined;
    const userText = latestUserTurnText(input.context.threadMessages);
    if (userText === undefined || userText.trim().length === 0) return undefined;
    const limits = await this.readLimits();
    if (!limits?.enabled) return undefined;
    const language = harnessLanguageOf(userText) ?? intent.media?.voiceLanguage ?? 'en';
    const askedSeconds = intent.media?.seconds ?? readVideoLength(userText);
    return {
      input,
      intent,
      userText,
      limits,
      language,
      locale: linkReplyLocale(language, userText),
      seconds: askedSeconds ?? limits.defaults.seconds,
      ...(askedSeconds === undefined ? {} : { askedSeconds }),
    };
  }

  /** Filmed first unless a drawn video was asked; a Free plan that may not film gets one drawn retry. */
  private async planAcrossLooks(turn: VideoProjectTurn): Promise<LlmResponse | undefined> {
    const askedFilmed = turn.intent.media?.look !== VideoProjectLookKind.DRAWN;
    let look = askedFilmed ? VideoProjectLookKind.FILMED : VideoProjectLookKind.DRAWN;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const result = await this.attempt(turn, look, askedFilmed);
      if (!result.retryDrawn) return result.response;
      look = VideoProjectLookKind.DRAWN;
    }
    return this.answer(turn.input, this.say(turn, 'failed'));
  }

  private async attempt(
    turn: VideoProjectTurn,
    look: VideoProjectLookKind,
    askedFilmed: boolean,
  ): Promise<VideoProjectAttempt> {
    const written = await this.write(turn, look);
    if (!written.ok) {
      const key = written.refused ? 'refused' : 'couldNotWrite';
      return { retryDrawn: false, response: this.answer(turn.input, this.say(turn, key)) };
    }
    const fitted = this.fit(turn, written.storyboard);
    const outcome = await this.create(turn, look, fitted.storyboard);
    if ('projectId' in outcome) {
      const content = `${this.say(turn, 'planned')}${this.lengthNote(turn, fitted.seconds)}`;
      return {
        retryDrawn: false,
        response: this.planned(turn.input, outcome.projectId, turn.userText, content),
      };
    }
    if ('contentRefusal' in outcome) {
      // The shared content gate said no (or could not answer): a translated notice, nothing priced, held or charged.
      this.logger.warn(`dispatch: refused by the content check code=${outcome.contentRefusal}`);
      const { provider, model, startTime, usedFallback } = turn.input;
      return {
        retryDrawn: false,
        response: imageMaskRefusalResponse(
          outcome.contentRefusal,
          provider,
          model,
          startTime,
          usedFallback,
        ),
      };
    }
    if ('unavailable' in outcome) {
      this.logger.warn('dispatch: image-service did not answer, the single clip path runs');
      return { retryDrawn: false, response: undefined };
    }
    const { code } = outcome.refusal;
    if (code === 'OFF') return { retryDrawn: false, response: undefined };
    if (code === 'FREE_NOT_ALLOWED' && look === VideoProjectLookKind.FILMED) {
      return { retryDrawn: true };
    }
    return {
      retryDrawn: false,
      response: this.refused(
        turn,
        outcome.refusal,
        askedFilmed && look === VideoProjectLookKind.DRAWN,
      ),
    };
  }

  /** The asked length made exact; a length nobody named is left as written. */
  private fit(turn: VideoProjectTurn, storyboard: Storyboard): FittedStoryboard {
    return turn.askedSeconds === undefined
      ? { storyboard, seconds: turn.seconds }
      : fitStoryboardSeconds(
          storyboard,
          turn.askedSeconds,
          turn.limits.limits.maxSayCharsPerSecond,
        );
  }

  private lengthNote(turn: VideoProjectTurn, seconds: number): string {
    const asked = turn.askedSeconds;
    return asked === undefined || asked === seconds
      ? ''
      : ` ${videoLengthNote(turn.locale, seconds, asked)}`;
  }

  /** A short video holds only so many shots of the shortest length a vendor films. */
  private writerLimits(turn: VideoProjectTurn): VideoProjectLimitsAnswer['limits'] {
    const { limits } = turn.limits;
    if (turn.askedSeconds === undefined) return limits;
    const room = Math.max(1, Math.floor(turn.askedSeconds / FILM_SHOT_MIN_SECONDS));
    return { ...limits, maxShots: Math.min(limits.maxShots, room) };
  }

  /** One sentence for a refusal; a drawn retry that was refused too first says why it was drawn. */
  private refused(
    turn: VideoProjectTurn,
    refusal: VideoProjectRefusal,
    wasRetriedAsDrawn: boolean,
  ): LlmResponse {
    const key = VIDEO_PROJECT_REFUSAL_REPLY.get(refusal.code) ?? 'failed';
    const asked: unknown = Reflect.get(refusal.params, 'max');
    const max = typeof asked === 'number' ? asked : undefined;
    this.logger.log(`dispatch: project refused code=${refusal.code}`);
    const prefix =
      wasRetriedAsDrawn && key !== 'freeNeedsDrawn' ? `${this.say(turn, 'freeNeedsDrawn')} ` : '';
    return this.answer(turn.input, `${prefix}${this.say(turn, key, max)}`);
  }

  private say(turn: VideoProjectTurn, key: VideoProjectReplyKey, max?: number): string {
    return videoProjectReply(turn.locale, key, max ?? turn.limits.defaults.maxSeconds);
  }

  private async readLimits(): Promise<VideoProjectLimitsAnswer | undefined> {
    try {
      const response = await httpRequest<VideoProjectLimitsAnswer>({
        url: `${AppConfig.get().IMAGE_SERVICE_URL}${VIDEO_PROJECT_INTERNAL_PATH}/director-limits`,
        method: 'GET',
        headers: { Authorization: buildInterServiceAuthHeader() },
        timeoutMs: MEDIA_READ_TIMEOUT_MS,
      });
      return response.ok ? response.data : undefined;
    } catch {
      return undefined;
    }
  }

  private async write(
    turn: VideoProjectTurn,
    look: VideoProjectLookKind,
  ): Promise<{ ok: true; storyboard: Storyboard } | { ok: false; refused: boolean }> {
    const { intent, userText, seconds, language, limits, input } = turn;
    const media = intent.media ?? {};
    const voice = media.voice ?? false;
    const request: DirectorRequest = {
      kind: look === VideoProjectLookKind.FILMED ? StoryboardKind.FILMED : StoryboardKind.MOTION,
      request: userText.slice(0, limits.limits.maxMaterialChars),
      language,
      shape: this.shapeOf(media.shape),
      targetSeconds: seconds,
      voice,
      music: media.music ?? false,
      captions: voice,
      assets: [],
      ...(media.source === 'LAST_ANSWER' ? this.materialOf(input.context, limits) : {}),
      ...(look === VideoProjectLookKind.DRAWN
        ? {
            motion: {
              height: this.motionHeightOf(media.height ?? limits.defaults.height),
              fps: VIDEO_PROJECT_MOTION_FPS,
              style: media.style ?? VIDEO_PROJECT_DEFAULT_STYLE,
            },
          }
        : {}),
    };
    const complete: DirectorComplete = async (call) => {
      // The user's own chat model first (their usual token cost, once); the admin planner chain is the fallback.
      const own = await input.directorModel?.(call);
      if (own !== null && own !== undefined) return own;
      const raw = await this.planner.askPlanner(
        `${call.system}\n\n${call.user}`,
        call.maxOutputTokens,
        (reply) => (reply.trim().length === 0 ? null : reply),
      );
      if (raw === null) throw new Error('no planner model answered');
      return raw;
    };
    const result = await writeStoryboard(request, this.writerLimits(turn), complete);
    if (result.ok) return { ok: true, storyboard: result.storyboard };
    this.logger.log(`dispatch: storyboard not written reason=${result.reason}`);
    return { ok: false, refused: result.reason === DirectorFailure.REFUSED };
  }

  private async create(
    turn: VideoProjectTurn,
    look: VideoProjectLookKind,
    storyboard: Storyboard,
  ): Promise<VideoProjectCreateOutcome> {
    const { input, intent } = turn;
    const media = intent.media ?? {};
    const lastUser = [...input.context.threadMessages].reverse().find((m) => m.role === 'USER');
    const voice = media.voice ?? false;
    try {
      const response = await httpRequest<VideoProjectCreateAnswer>({
        url: `${AppConfig.get().IMAGE_SERVICE_URL}${VIDEO_PROJECT_INTERNAL_PATH}`,
        method: 'POST',
        headers: { Authorization: buildInterServiceAuthHeader() },
        body: {
          userId: input.userId,
          requestText: turn.userText.slice(0, turn.limits.limits.maxMaterialChars),
          // One chat turn makes one project, also when the turn is answered again after a restart.
          idempotencyKey:
            lastUser === undefined ? `chat:${randomUUID()}` : `chat:${lastUser.id}:${look}`,
          ...(lastUser === undefined
            ? {}
            : { threadId: lastUser.threadId, userMessageId: lastUser.id }),
          look,
          bestQuality: false,
          language: turn.language,
          shape: this.shapeOf(media.shape),
          ...(media.height === undefined ? {} : { height: media.height }),
          seconds: turn.seconds,
          voice,
          music: media.music ?? false,
          captions: voice,
          storyboard,
        },
        timeoutMs: VIDEO_SERVICE_TIMEOUT_MS,
      });
      if (!response.ok) {
        const contentRefusal = readImageMaskRefusalCode(response.status, response.data);
        return contentRefusal === undefined
          ? { ok: false, unavailable: true }
          : { ok: false, contentRefusal };
      }
      const { projectId, refusal } = response.data;
      if (projectId !== undefined) return { ok: true, projectId };
      return refusal === undefined ? { ok: false, unavailable: true } : { ok: false, refusal };
    } catch {
      return { ok: false, unavailable: true };
    }
  }

  private planned(
    input: VideoProjectDispatchInput,
    projectId: string,
    userText: string,
    content: string,
  ): LlmResponse {
    this.logger.log(`dispatch: project planned id=${projectId}`);
    return {
      ...this.answer(input, content),
      mediaGenerations: [
        {
          kind: MediaKind.VIDEO_PROJECT,
          id: projectId,
          status: MediaGenerationState.IN_PROGRESS,
          prompt: userText.slice(0, VIDEO_PROJECT_PROMPT_CARD_CHARS),
        },
      ],
    };
  }

  private answer(input: VideoProjectDispatchInput, content: string): LlmResponse {
    return {
      content,
      provider: input.provider,
      model: input.model,
      latencyMs: Date.now() - input.startTime,
      finishReason: 'stop',
      usedFallback: input.usedFallback,
    };
  }

  private shapeOf(shape: string | undefined): StoryboardShape {
    return (shape ?? VIDEO_PROJECT_DEFAULT_SHAPE) as StoryboardShape;
  }

  private motionHeightOf(asked: number): 480 | 720 | 1080 {
    return VIDEO_PROJECT_MOTION_HEIGHTS.find((height) => height >= asked) ?? 1080;
  }

  /** The last answer, when the user said "make a video of that". */
  private materialOf(
    context: AssembledContext,
    limits: VideoProjectLimitsAnswer,
  ): { material?: string } {
    const last = [...context.threadMessages].reverse().find((m) => m.role === 'ASSISTANT');
    const text = last?.content.trim() ?? '';
    return text.length === 0 ? {} : { material: text.slice(0, limits.limits.maxMaterialChars) };
  }
}
