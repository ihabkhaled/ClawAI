import { randomUUID } from 'node:crypto';

import { Injectable, Logger, Optional } from '@nestjs/common';
import { readVideoLength } from '@claw/shared-utilities';

import { AppConfig } from '../../../app/config/app.config';
import { ImageMaskRefusalCode } from '../../../common/enums';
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
import {
  VIDEO_PROJECT_START_MARGIN_MS,
  VIDEO_SERVICE_TIMEOUT_MS,
} from '../constants/video-generation.constants';
import { MediaGenerationState } from '../enums/media-generation-state.enum';
import { ContentPrecheckSurface } from '../enums/content-precheck-surface.enum';
import { MediaKind } from '../enums/media-kind.enum';
import { VideoProjectLookKind } from '../enums/video-project-look.enum';
import { ResearchGateService } from '../services/research-gate.service';
import type { AssembledContext } from '../types/context.types';
import type { DirectorCharges } from '../types/director-charges.types';
import type { LlmResponse } from '../types/execution.types';
import type {
  MediaGenerationRef,
  MediaToolArgs,
  VideoToolProject,
} from '../types/media-tools.types';
import type { FittedStoryboard } from '../types/video-storyboard-length.types';
import type {
  DirectorModelAsk,
  VideoProjectAttempt,
  VideoProjectCreateAnswer,
  VideoProjectCreateOutcome,
  VideoProjectDispatchInput,
  VideoProjectLimitsAnswer,
  VideoProjectPreflight,
  VideoProjectRefusal,
  VideoProjectTurn,
} from '../types/video-project-dispatch.types';
import { readContentPrecheckRefusal } from '../utilities/content-precheck.utility';
import {
  countKeptStory,
  holdDirectorCharges,
  newDirectorCharges,
} from '../utilities/director-charges.utility';
import {
  imageMaskRefusalResponse,
  readImageMaskRefusalCode,
} from '../utilities/image-mask-refusal.utility';
import { harnessLanguageOf } from '../utilities/harness-language.utility';
import { linkReplyLocale } from '../utilities/link-file-reply.utility';
import { labRunIdOf } from '../utilities/plugin-refs.utility';
import { latestUserTurnText } from '../utilities/quoted-turn.utility';
import { currentAnswerLane, currentTurnKey } from '../utilities/turn-charge.utility';
import { authoritativeTurnIntent } from '../utilities/turn-intent.utility';
import { toolCallNeedsProject } from '../utilities/video-project-need.utility';
import {
  videoLengthNote,
  videoProjectReply,
  videoToolProject,
} from '../utilities/video-project-reply.utility';
import { fitStoryboardSeconds } from '../utilities/video-storyboard-length.utility';
import { VideoStoryRefundManager } from './video-story-refund.manager';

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

  constructor(
    private readonly planner: ResearchGateService,
    @Optional() private readonly stories?: VideoStoryRefundManager,
  ) {}

  async dispatch(input: VideoProjectDispatchInput): Promise<LlmResponse | undefined> {
    const turn = await this.openTurn(input);
    if (turn === undefined) return undefined;
    if (turn.seconds > turn.limits.defaults.maxSeconds) {
      return this.answer(input, this.say(turn, 'tooLong'));
    }
    // Before the storyboard is written: that call may be the user's paid model, and a refusal charges nothing.
    const refusal = await readContentPrecheckRefusal({
      userId: input.userId,
      surface: ContentPrecheckSurface.VIDEO_PROJECT,
      texts: [turn.userText.slice(0, turn.limits.limits.maxMaterialChars)],
    });
    return refusal === undefined ? this.planAcrossLooks(turn) : this.contentRefused(input, refusal);
  }

  /**
   * The same decision for a chat model that called `generate_video` itself: a project instead of the clip when one
   * clip cannot answer, at most one per answer. `undefined` = make the clip (also while projects are off).
   */
  async fromToolCall(
    context: AssembledContext,
    args: MediaToolArgs,
    made: readonly MediaGenerationRef[],
    directorModel?: DirectorModelAsk,
  ): Promise<VideoToolProject | undefined> {
    if (!toolCallNeedsProject(args, context)) return undefined;
    if (made.some((ref) => ref.kind === MediaKind.VIDEO_PROJECT)) {
      return videoToolProject('The whole video is already planned as one project.', []);
    }
    const answer = await this.dispatch({
      // Only names the answer object; a director bills under its own model.
      provider: '',
      model: '',
      context,
      startTime: Date.now(),
      usedFallback: false,
      userId: context.userId,
      ...(directorModel === undefined ? {} : { directorModel }),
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
    const limits = await this.readLimits(input.userId);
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
    const clearance = await this.clearance(turn, look);
    if (clearance.refusal !== undefined) {
      return this.declined(turn, look, askedFilmed, clearance.refusal);
    }
    const charges = newDirectorCharges((ids) =>
      Promise.resolve(this.stories?.open(turn.input.userId, ids)),
    );
    let result: VideoProjectAttempt | undefined;
    let notGivenBack = false;
    try {
      result = await this.story(turn, look, askedFilmed, clearance.ownWriter === true, charges);
    } finally {
      notGivenBack = await this.settle(turn.input.userId, charges);
    }
    return notGivenBack ? this.chargedAnyway(turn, result) : result;
  }

  /**
   * Counts a kept story, or gives a lost one back. Only so many are given back per user and hour; past that it is
   * charged and counted like any answer, and true says the reply must say so.
   */
  private async settle(userId: string, charges: DirectorCharges): Promise<boolean> {
    if (charges.keep) await this.stories?.keep(charges.requestIds);
    const givenBack = charges.keep || (await this.stories?.refund(userId, charges.requestIds));
    const notGivenBack = givenBack === false;
    if (notGivenBack) charges.keep = true;
    await countKeptStory(charges);
    return notGivenBack;
  }

  /** The same end, saying the writing was charged. No single clip follows a story that was charged this way. */
  private chargedAnyway(turn: VideoProjectTurn, result: VideoProjectAttempt): VideoProjectAttempt {
    if (result.retryDrawn) return result;
    const content = this.say(turn, 'chargedOverLimit');
    return {
      retryDrawn: false,
      response: { ...(result.response ?? this.answer(turn.input, content)), content },
    };
  }

  /**
   * Writes the story and hands it over. `charges.keep` stays false for every end that is our fault (unreadable,
   * refused by our rules or limits, a service down), so the user does not pay for it.
   */
  private async story(
    turn: VideoProjectTurn,
    look: VideoProjectLookKind,
    askedFilmed: boolean,
    ownWriter: boolean,
    charges: DirectorCharges,
  ): Promise<VideoProjectAttempt> {
    const written = await holdDirectorCharges(charges, () => this.write(turn, look, ownWriter));
    if (!written.ok) {
      // A writer declining the request is an answer, charged like a refused chat answer.
      charges.keep = written.refused;
      const key = written.refused ? 'refused' : 'couldNotWrite';
      return { retryDrawn: false, response: this.answer(turn.input, this.say(turn, key)) };
    }
    const fitted = this.fit(turn, written.storyboard);
    const outcome = await this.create(turn, look, fitted.storyboard);
    if ('projectId' in outcome) {
      charges.keep = true;
      // The user's own model wrote it: that is charged like a chat message and is not in the card's price.
      const cost = charges.counts.length > 0 ? ` ${this.say(turn, 'storyCost')}` : '';
      const content = `${this.say(turn, 'planned')}${this.lengthNote(turn, fitted.seconds)}${cost}`;
      return {
        retryDrawn: false,
        response: this.planned(turn.input, outcome.projectId, turn.userText, content),
      };
    }
    if ('contentRefusal' in outcome) {
      // Refused for what was asked is charged; a check that could not answer is our fault.
      charges.keep = outcome.contentRefusal === ImageMaskRefusalCode.CONTENT_NOT_ALLOWED;
      return {
        retryDrawn: false,
        response: this.contentRefused(turn.input, outcome.contentRefusal),
      };
    }
    if ('unconfirmed' in outcome) {
      // It may still be made and charged, so no single clip is made for the same request.
      return {
        retryDrawn: false,
        response: this.answer(turn.input, this.say(turn, 'unconfirmed')),
      };
    }
    if ('unavailable' in outcome) {
      this.logger.warn('dispatch: image-service did not answer, the single clip path runs');
      return { retryDrawn: false, response: undefined };
    }
    return this.declined(turn, look, askedFilmed, outcome.refusal);
  }

  /** image-service said no: filmed on a plan that may not film is retried drawn, anything else is one sentence. */
  private declined(
    turn: VideoProjectTurn,
    look: VideoProjectLookKind,
    askedFilmed: boolean,
    refusal: VideoProjectRefusal,
  ): VideoProjectAttempt {
    const { code } = refusal;
    if (code === 'OFF') return { retryDrawn: false, response: undefined };
    if (code === 'FREE_NOT_ALLOWED' && look === VideoProjectLookKind.FILMED) {
      return { retryDrawn: true };
    }
    return {
      retryDrawn: false,
      response: this.refused(turn, refusal, askedFilmed && look === VideoProjectLookKind.DRAWN),
    };
  }

  /**
   * Asked before the user's own model writes anything: would this video be made for them, and is it surely paid for.
   * Without a director nothing is asked, the admin planner costs the user nothing. No answer also means the planner.
   */
  private async clearance(
    turn: VideoProjectTurn,
    look: VideoProjectLookKind,
  ): Promise<VideoProjectPreflight> {
    if (turn.input.directorModel === undefined) return {};
    const media = turn.intent.media ?? {};
    // A filmed video is priced by the second, so a length nobody named may cost up to the longest one.
    const open = turn.askedSeconds === undefined && look === VideoProjectLookKind.FILMED;
    try {
      const response = await httpRequest<VideoProjectPreflight>({
        url: `${AppConfig.get().IMAGE_SERVICE_URL}${VIDEO_PROJECT_INTERNAL_PATH}/preflight`,
        method: 'POST',
        headers: { Authorization: buildInterServiceAuthHeader() },
        body: {
          userId: turn.input.userId,
          look,
          shape: this.shapeOf(media.shape),
          ...(media.height === undefined ? {} : { height: media.height }),
          seconds: turn.seconds,
          longestSeconds: open ? turn.limits.defaults.maxSeconds : turn.seconds,
          voice: media.voice ?? false,
          music: media.music ?? false,
        },
        timeoutMs: MEDIA_READ_TIMEOUT_MS,
      });
      return response.ok ? response.data : {};
    } catch {
      return {};
    }
  }

  /** The shared content gate said no (or could not answer): a translated notice, nothing priced, held or charged. */
  private contentRefused(
    input: VideoProjectDispatchInput,
    code: ImageMaskRefusalCode,
  ): LlmResponse {
    this.logger.warn(`dispatch: refused by the content check code=${code}`);
    const { provider, model, startTime, usedFallback } = input;
    return imageMaskRefusalResponse(code, provider, model, startTime, usedFallback);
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
    const price: unknown = Reflect.get(refusal.params, 'priceMicroUsd');
    return this.answer(turn.input, `${prefix}${this.say(turn, key, max, price)}`);
  }

  private say(
    turn: VideoProjectTurn,
    key: VideoProjectReplyKey,
    max?: number,
    priceMicroUsd?: unknown,
  ): string {
    const seconds = max ?? turn.limits.defaults.maxSeconds;
    return videoProjectReply(turn.locale, key, seconds, priceMicroUsd);
  }

  private async readLimits(userId: string): Promise<VideoProjectLimitsAnswer | undefined> {
    try {
      const response = await httpRequest<VideoProjectLimitsAnswer>({
        url: `${AppConfig.get().IMAGE_SERVICE_URL}${VIDEO_PROJECT_INTERNAL_PATH}/director-limits?userId=${encodeURIComponent(userId)}`,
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
    ownWriter: boolean,
  ): Promise<{ ok: true; storyboard: Storyboard } | { ok: false; refused: boolean }> {
    const { intent, userText, seconds, language, limits, input } = turn;
    const media = intent.media ?? {};
    // A plan without a voice gets no spoken lines written and no repair paid for them; create is still told.
    const voice = (media.voice ?? false) && limits.voiceIncluded !== false;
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
      const own = ownWriter ? await input.directorModel?.(call) : null;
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
    const lane = currentAnswerLane();
    // One answer makes one project: a redelivery finds it, a regenerate and each Compare lane get their own.
    const idempotencyKey =
      lastUser === undefined
        ? `chat:${randomUUID()}`
        : ['chat', currentTurnKey() ?? labRunIdOf(lastUser.id), lane, look]
            .filter(Boolean)
            .join(':');
    try {
      const response = await httpRequest<VideoProjectCreateAnswer>({
        url: `${AppConfig.get().IMAGE_SERVICE_URL}${VIDEO_PROJECT_INTERNAL_PATH}`,
        method: 'POST',
        headers: { Authorization: buildInterServiceAuthHeader() },
        body: {
          userId: input.userId,
          requestText: turn.userText.slice(0, turn.limits.limits.maxMaterialChars),
          idempotencyKey,
          // Several answers to one message could start several videos: each shows its price and waits.
          ...(lane === undefined ? {} : { confirmFirst: true }),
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
          // Past this nobody is waiting, so the project must not start and charge without its card.
          startBy: Date.now() + VIDEO_SERVICE_TIMEOUT_MS - VIDEO_PROJECT_START_MARGIN_MS,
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
      // No answer is not a no: the project may exist.
      return this.lookUp(input.userId, idempotencyKey);
    }
  }

  private async lookUp(userId: string, idempotencyKey: string): Promise<VideoProjectCreateOutcome> {
    const query = new URLSearchParams({ userId, idempotencyKey }).toString();
    try {
      const response = await httpRequest<VideoProjectCreateAnswer>({
        url: `${AppConfig.get().IMAGE_SERVICE_URL}${VIDEO_PROJECT_INTERNAL_PATH}/by-key?${query}`,
        method: 'GET',
        headers: { Authorization: buildInterServiceAuthHeader() },
        timeoutMs: MEDIA_READ_TIMEOUT_MS,
      });
      const projectId = response.ok ? response.data.projectId : undefined;
      if (projectId !== undefined) return { ok: true, projectId };
    } catch {
      this.logger.warn('dispatch: the project could not be looked up');
    }
    return { ok: false, unconfirmed: true };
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
