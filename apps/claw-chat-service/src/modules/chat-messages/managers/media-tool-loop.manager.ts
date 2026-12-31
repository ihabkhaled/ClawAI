import { Injectable, Logger, Optional } from '@nestjs/common';
import { CachedSettingsReader } from '@claw/shared-settings';
import { type ImageMaskRefusalCode } from '../../../common/enums';
import { ChatSurface } from '../../../common/enums/chat-surface.enum';
import { ToolChoiceMode } from '../../../common/enums/tool-choice-mode.enum';
import { withCallerAbort } from '../../../common/utilities/abort-signal.utility';
import {
  MEDIA_CANCELLED_TURN_TTL_MS,
  MEDIA_CHAIN_STOP_REASONS,
  MEDIA_CLAIM_REMOVED_TEXT,
  MEDIA_CLAIM_RETRY_INSTRUCTION,
  MEDIA_CREDIT_ERROR_CODES,
  MEDIA_LOOP_PLAIN_OPTIONS,
  MEDIA_PLAN_ERROR_CODES,
  MEDIA_PLAN_LIMIT_ERROR_CODE,
  MEDIA_POLL,
  MEDIA_PROMPT_CARD_CHARS,
  MEDIA_PROMPT_MAX_CHARS,
  MEDIA_RESULT_HINT_ALREADY_MADE,
  MEDIA_RESULT_HINT_BUDGET,
  MEDIA_RESULT_HINT_CANCELLED,
  MEDIA_RESULT_HINT_CREDIT,
  MEDIA_RESULT_HINT_FAILED,
  MEDIA_RESULT_HINT_MODEL_DENIED,
  MEDIA_RESULT_HINT_NO_MODEL,
  MEDIA_RESULT_HINT_PART_OF_VIDEO,
  MEDIA_RESULT_HINT_PENDING,
  MEDIA_RESULT_HINT_PLAN,
  MEDIA_RESULT_HINT_PLAN_LIMIT,
  MEDIA_RESULT_HINT_READY,
  MEDIA_RESULT_HINT_UNKNOWN_TOOL,
  MEDIA_RESULT_TEXT_MAX_CHARS,
  MEDIA_STOPPED_TEXT,
  MEDIA_TOOL_FENCE_SOURCE,
  MEDIA_TOOL_KINDS,
  MEDIA_TOOL_MAX_ROUNDS,
  MEDIA_TOOL_TURN_BUDGET_MAX_KEYS,
  MEDIA_TOOL_TURN_BUDGET_TTL_MS,
  MEDIA_TOOLS_INSTRUCTION,
} from '../constants/media-tools.constants';
import { PLUGIN_UNTRUSTED_RESULTS_INSTRUCTION } from '../constants/plugin-tools.constants';
import { IMAGE_GENERATION_PLAN_FEATURE } from '../constants/plan-feature-refusal.constants';
import type { DirectorModelAsk } from '../types/video-project-dispatch.types';
import type { ToolDefinitionDto } from '../dto/runtime-v2.dto';
import { chatSettingsRegistry } from '../../tunable-settings/settings/chat.settings';
import { readChatSetting } from '../../tunable-settings/utilities/chat-setting-reader.utility';
import { MediaGenerationState } from '../enums/media-generation-state.enum';
import { MediaKind } from '../enums/media-kind.enum';
import { ModelTurnKind } from '../enums/model-turn-kind.enum';
import { MediaCatalogManager } from './media-catalog.manager';
import { VideoProjectDispatchManager } from './video-project-dispatch.manager';
import { AccessControlService } from '../services/access-control.service';
import { ChatStreamService } from '../services/chat-stream.service';
import { StreamCancellationService } from '../services/stream-cancellation.service';
import type { AssembledContext } from '../types/context.types';
import type { ExecutionOptions } from '../types/execution-options.types';
import type { LlmResponse } from '../types/execution.types';
import type {
  MadeMediaState,
  MediaAwaitOutcome,
  MediaCallOutcome,
  MediaGenerationRef,
  MediaLoopState,
  MediaSnapshot,
  MediaStartOutcome,
  MediaTarget,
  MediaToolArgs,
  MediaToolLoopArgs,
  MediaWithoutToolsInput,
  MediaWithoutToolsTurn,
} from '../types/media-tools.types';
import type { NormalizedToolCall } from '../types/provider-tool.types';
import type { ToolTurn } from '../types/tool-turn.types';
import { answerSegmentsField, keepAnswerSegment } from '../utilities/answer-segment.utility';
import { MEDIA_MADE_NOTES } from '../constants/media-made-note.constants';
import {
  MEDIA_NOT_MADE_NOTES,
  MEDIA_NOT_MADE_REASON_BY_CODE,
} from '../constants/media-not-made-note.constants';
import { MediaNotMadeReason } from '../enums/media-not-made-reason.enum';
import { TurnChargeKind } from '../enums/turn-charge-kind.enum';
import { imagePlanRefusalResponse } from '../utilities/plan-feature-refusal.utility';
import { currentLocalOnlyTurn } from '../utilities/local-only-turn.utility';
import {
  claimTurnCharge,
  currentAnswerLane,
  currentTurnKey,
} from '../utilities/turn-charge.utility';
import { authoritativeTurnIntent } from '../utilities/turn-intent.utility';
import { MEDIA_REFUSAL_AFTER_RESULT_TEXT } from '../constants/image-mask-refusal.constants';
import { imageMaskRefusalResponse } from '../utilities/image-mask-refusal.utility';
import {
  besideMediaContext,
  joinMediaAnswer,
  takesTextBesideMedia,
} from '../utilities/candidate-attempt.utility';
import { noteMadeMedia } from '../utilities/lane-media.utility';
import { claimsMedia, stripMediaClaims } from '../utilities/media-claim.utility';
import { isAbortedSignal, mediaFamily } from '../utilities/media-metadata.utility';
import { classifyModelTurn } from '../utilities/model-turn.utility';
import {
  detectTurnAudioKind,
  detectTurnMediaKind,
  isClearMediaRequest,
  turnAsksForMedia,
} from '../utilities/media-tool-eligibility.utility';
import { awaitMedia, cancelMedia, startMedia } from '../utilities/media-gateway.utility';
import {
  buildMediaToolCatalog,
  kindEntry,
  mediaKindOfTool,
  parseMediaToolArgs,
  resolveMediaTargets,
  toMediaStartRequest,
} from '../utilities/media-tool-definition.utility';
import { toToolTurnCall } from '../utilities/provider-tool-translation.utility';
import { fencePluginResult, sanitizePluginText } from '../utilities/plugin-result-fence.utility';
import { harnessLanguageOf } from '../utilities/harness-language.utility';
import { linkReplyLocale } from '../utilities/link-file-reply.utility';
import { isProviderErrorResponse } from '../utilities/provider-error-response.utility';
import { videoProjectReply } from '../utilities/video-project-reply.utility';
import { needsPluginLoop } from '../utilities/plugin-refs.utility';
import { latestUserTurnText } from '../utilities/quoted-turn.utility';
import { withAskedClipWishes } from '../utilities/video-project-need.utility';

/**
 * Lets a tool-calling chat model make media: offers `generate_image`, `generate_video` and
 * `generate_audio`, runs the call through the media gateway, waits (bounded) for the result
 * and feeds it back to the SAME model as the tool result, so the model writes the final reply.
 * The finished media rides on the answer as `mediaGenerations`, which the thread renders as cards.
 *
 * It does not call a model itself. `callModel` is one paid chokepoint call, so every round is
 * metered, held and ledgered by `callProvider` like any other. Plan gate and media metering stay
 * in the media service; the plan is also checked here so a plan without media never sees the
 * tools and a clear media request still gets the existing upgrade notice.
 *
 * A turn cannot spend without limit: `chat.mediaToolCallsPerAnswer` calls per answer,
 * `MEDIA_TOOL_TURN_BUDGET` per user message across all Compare lanes, bounded polling, and Stop
 * ends the wait.
 */
@Injectable()
export class MediaToolLoopManager {
  private readonly logger = new Logger(MediaToolLoopManager.name);
  private readonly turnUsage = new Map<string, { used: number; expiresAt: number }>();
  /** Turns the user stopped: no loop for the same user message may start again (an upstream retry). */
  private readonly cancelledTurns = new Map<string, number>();
  private readonly madeByTurn = new Map<
    string,
    { refs: MediaGenerationRef[]; expiresAt: number }
  >();

  constructor(
    private readonly accessControl: AccessControlService,
    @Optional() private readonly cancellation?: StreamCancellationService,
    @Optional() private readonly catalog?: MediaCatalogManager,
    @Optional() private readonly stream?: ChatStreamService,
    // Optional so hand-built specs keep their shape; without it the registry default applies (rule 76).
    @Optional() private readonly settings?: CachedSettingsReader,
    @Optional() private readonly videoProjects?: VideoProjectDispatchManager,
  ) {}

  async run(args: MediaToolLoopArgs): Promise<LlmResponse> {
    const base: AssembledContext = { ...args.context, mediaToolsHandled: true };
    const options: ExecutionOptions = {
      ...(args.executionOptions ?? MEDIA_LOOP_PLAIN_OPTIONS),
      fastPathEnabled: false,
      // Every round of a tool loop is paid; the provider's own search is never added to one.
      vendorToolsOffer: false,
    };
    const text = latestUserTurnText(args.context.threadMessages) ?? '';
    if (!(await this.planAllows(args.context.userId))) {
      return this.planDeniedAnswer(args, base, options, text);
    }
    const definitions = buildMediaToolCatalog(MEDIA_TOOL_KINDS);
    const lastUser = this.lastRealUser(args.context);
    const state: MediaLoopState = {
      context: this.withInstructions(base),
      ...this.startingWith(lastUser?.id),
      segments: [],
      callsMade: 0,
      planDenied: false,
      cancelled: false,
      turnKey: `${args.context.userId}:${lastUser?.id ?? 'turn'}`,
      claimRetried: false,
    };
    const threadId = lastUser?.threadId;
    if (this.wasCancelled(state.turnKey)) return this.stoppedAnswer(args.planRefusal(), state);
    const stop = this.registerStop(args.context, threadId);
    // Stop, or the caller's deadline (a timed-out lane): either ends the wait and cancels the generation.
    const signal = this.waitSignal(stop.controller, args.context.callAbortSignal);
    try {
      return await this.toolRounds({ args, state, options, definitions, signal });
    } finally {
      if (stop.owned && threadId !== undefined) this.cancellation?.release(threadId);
    }
  }

  /** The Stop controller's signal and the caller's deadline, as one signal; undefined when there is neither. */
  private waitSignal(
    controller: AbortController | undefined,
    deadline: AbortSignal | undefined,
  ): AbortSignal | undefined {
    return controller === undefined ? deadline : withCallerAbort(controller.signal, deadline);
  }

  /**
   * Only a single-lane chat turn, or the ONE final-answer step of an orchestration, owns the
   * thread's Stop key; Compare lanes run side by side and must not abort each other, so their
   * wait is bounded by the poll cap alone.
   */
  private registerStop(
    context: AssembledContext,
    threadId: string | undefined,
  ): { controller: AbortController | undefined; owned: boolean } {
    if (threadId === undefined || this.cancellation === undefined) {
      return { controller: undefined, owned: false };
    }
    // The final step of an orchestration listens to the turn's own controller (registered for the
    // whole run by `MediaFinalStepManager.runScoped`): registering again would abort that turn.
    if (context.mediaFinalStep === true) {
      const scoped = this.cancellation.getController(threadId);
      if (scoped !== undefined) return { controller: scoped, owned: false };
    }
    const owns =
      (context.platformSurface ?? ChatSurface.CHAT) === ChatSurface.CHAT ||
      context.mediaFinalStep === true;
    return owns
      ? { controller: this.cancellation.register(threadId), owned: true }
      : { controller: undefined, owned: false };
  }

  /** The last message the user typed (a mode's synthetic prompt turn is not one). */
  private lastRealUser(
    context: AssembledContext,
  ): AssembledContext['threadMessages'][number] | undefined {
    return [...context.threadMessages]
      .reverse()
      .find((m) => m.role === 'USER' && !m.id.startsWith('mode-prompt-'));
  }

  /**
   * Media for a final answer whose model cannot call tools (Ollama, any non-tool provider): the
   * user's own request is the prompt, the kind comes from the shared classifiers, and the SAME
   * machinery runs once: plan gate, shared per-message budget, provider fallback list, Stop. The
   * card alone says the rest; no text is added.
   */
  async generateDirect(
    context: AssembledContext,
    signal: AbortSignal | undefined,
    directorModel?: DirectorModelAsk,
  ): Promise<{
    generations: MediaGenerationRef[];
    cancelled: boolean;
    contentRefusal?: ImageMaskRefusalCode;
    refusedCode?: string;
  }> {
    const text = latestUserTurnText(context.threadMessages) ?? '';
    // A MODEL intent from routing names the kind in any language (ADR-218); else keywords.
    const kind = detectTurnMediaKind(context, text);
    const lastUser = this.lastRealUser(context);
    const turnKey = `${context.userId}:${lastUser?.id ?? 'turn'}`;
    if (
      kind === undefined ||
      !(await this.planAllows(context.userId)) ||
      !this.takeBudget(turnKey)
    ) {
      return { generations: [], cancelled: false };
    }
    const state: MediaLoopState = {
      context,
      ...this.startingWith(lastUser?.id),
      segments: [],
      callsMade: 1,
      planDenied: false,
      cancelled: false,
      turnKey,
      claimRetried: false,
    };
    const toolArgs: MediaToolArgs = {
      kind,
      prompt: text.slice(0, MEDIA_PROMPT_MAX_CHARS),
      audioKind: kind === MediaKind.AUDIO ? detectTurnAudioKind(context, text) : undefined,
    };
    await this.generate(
      {
        context,
        executionOptions: undefined,
        // The direct path never asks a model or shows a plan notice: these are not called.
        callModel: () => Promise.reject(new Error('generateDirect does not call a model')),
        planRefusal: () => ({ content: '', provider: '', model: '' }) as LlmResponse,
        ...(directorModel === undefined ? {} : { directorModel }),
      },
      state,
      toolArgs,
      signal,
    );
    return {
      generations: state.generations,
      cancelled: state.cancelled,
      ...(state.refusedCode === undefined ? {} : { refusedCode: state.refusedCode }),
      ...(state.contentRefusal === undefined ? {} : { contentRefusal: state.contentRefusal }),
    };
  }

  /** The media earlier runs of this turn made. A regenerate or an edit is a new turn and starts empty. */
  private startingWith(messageId: string | undefined): {
    generations: MediaGenerationRef[];
    earlier: readonly MediaGenerationRef[];
  } {
    const key = this.turnMediaKey(messageId);
    const earlier = key === undefined ? [] : (this.madeByTurn.get(key)?.refs ?? []);
    return { generations: [...earlier], earlier };
  }

  private turnMediaKey(messageId: string | undefined): string | undefined {
    const turn = currentTurnKey();
    return turn === undefined
      ? undefined
      : `${turn}|${currentAnswerLane() ?? ''}|${messageId ?? ''}`;
  }

  private remember(state: MadeMediaState): void {
    const key = this.turnMediaKey(this.lastRealUser(state.context)?.id);
    const refs = state.generations.filter((made) => made.status !== MediaGenerationState.FAILED);
    noteMadeMedia(refs);
    if (key === undefined || refs.length === 0) return;
    const now = Date.now();
    for (const [stored, entry] of this.madeByTurn) {
      if (entry.expiresAt <= now) this.madeByTurn.delete(stored);
    }
    this.madeByTurn.set(key, { refs, expiresAt: now + MEDIA_TOOL_TURN_BUDGET_TTL_MS });
  }

  /**
   * A backup model that gets no media tools: the asked media is made here, under the same plan, credit,
   * price and Start rules, instead of letting the model say it has no tool. `undefined` = the model answers.
   */
  async answerWithoutTools(input: MediaWithoutToolsInput): Promise<LlmResponse | undefined> {
    const { context, provider, model, startTime, directorModel } = input;
    const text = latestUserTurnText(context.threadMessages) ?? '';
    const kind = this.directKind(context, text);
    if (kind === undefined) return undefined;
    const answer = (content: string): LlmResponse => ({
      content,
      provider,
      model,
      latencyMs: Date.now() - startTime,
      finishReason: 'stop',
      usedFallback: true,
    });
    const locale = linkReplyLocale(harnessLanguageOf(text) ?? 'en', text);
    const lastUser = this.lastRealUser(context);
    const { earlier } = this.startingWith(lastUser?.id);
    if (earlier.length > 0) {
      return this.withMadeText(
        { ...answer(''), mediaGenerations: [...earlier] },
        { context, generations: [...earlier] },
      );
    }
    if (!(await this.planAllows(context.userId))) {
      return imagePlanRefusalResponse(
        IMAGE_GENERATION_PLAN_FEATURE,
        provider,
        model,
        startTime,
        true,
      );
    }
    const handled: AssembledContext = { ...context, mediaToolsHandled: true };
    const threadId = lastUser?.threadId;
    // Inside a running tool loop the turn already owns Stop: registering again would abort it.
    const stop =
      input.stopSignal === undefined
        ? this.registerStop(handled, threadId)
        : { controller: undefined, owned: false };
    try {
      const signal = input.stopSignal ?? this.waitSignal(stop.controller, context.callAbortSignal);
      return await this.makeWithoutModel({ handled, kind, locale, answer, directorModel }, signal, {
        provider,
        model,
        startTime,
      });
    } finally {
      if (stop.owned && threadId !== undefined) this.cancellation?.release(threadId);
    }
  }

  /** The kind a normal chat turn clearly asks to have made; never in a local-only conversation. */
  private directKind(context: AssembledContext, text: string): MediaKind | undefined {
    const eligible =
      (context.platformSurface ?? ChatSurface.CHAT) === ChatSurface.CHAT &&
      currentLocalOnlyTurn() === undefined &&
      // An attached app or a running tool step has its own loop: the media is one step of it, not the answer.
      !needsPluginLoop(context) &&
      (context.toolTurns?.length ?? 0) === 0 &&
      turnAsksForMedia(context, text) &&
      isClearMediaRequest(context, text);
    return eligible ? detectTurnMediaKind(context, text) : undefined;
  }

  private async makeWithoutModel(
    turn: MediaWithoutToolsTurn,
    signal: AbortSignal | undefined,
    target: { provider: string; model: string; startTime: number },
  ): Promise<LlmResponse> {
    const { handled, kind, locale, answer, directorModel } = turn;
    // A video goes the way a picked video model goes: one project with its price, Start and Free rules.
    if (kind === MediaKind.VIDEO) {
      const project = await this.videoProjects?.dispatch({
        ...target,
        context: handled,
        usedFallback: true,
        userId: handled.userId,
        ...(directorModel === undefined ? {} : { directorModel }),
      });
      if (project !== undefined) {
        this.remember({
          context: handled,
          generations: [...(project.mediaGenerations ?? [])],
        });
        return project;
      }
    }
    const made = await this.generateDirect(handled, signal, directorModel);
    if (made.cancelled) return answer(MEDIA_STOPPED_TEXT);
    if (made.contentRefusal !== undefined) {
      return imageMaskRefusalResponse(
        made.contentRefusal,
        target.provider,
        target.model,
        target.startTime,
        true,
      );
    }
    if (made.generations.length > 0) {
      return this.withMadeText(
        { ...answer(''), mediaGenerations: made.generations },
        { context: handled, generations: made.generations },
      );
    }
    const note =
      MEDIA_NOT_MADE_REASON_BY_CODE.get(made.refusedCode ?? '') ?? MediaNotMadeReason.FAILED;
    const notes = Reflect.get(MEDIA_NOT_MADE_NOTES, note) as object;
    return answer(Reflect.get(notes, locale) as string);
  }

  private async planAllows(userId: string): Promise<boolean> {
    try {
      return await this.accessControl.hasPlanFeatureFor(userId, IMAGE_GENERATION_PLAN_FEATURE);
    } catch (error: unknown) {
      this.logger.warn(
        `planAllows: plan lookup failed, media tools not offered - ${error instanceof Error ? error.message : 'error'}`,
      );
      return false;
    }
  }

  /** No tools for this plan: a clear media request gets the existing upgrade notice, else a plain answer. */
  private async planDeniedAnswer(
    args: MediaToolLoopArgs,
    base: AssembledContext,
    options: ExecutionOptions,
    text: string,
  ): Promise<LlmResponse> {
    return isClearMediaRequest(base, text)
      ? args.planRefusal()
      : this.withoutFalseClaim(await args.callModel({ round: 0, context: base, options }), []);
  }

  private async toolRounds(input: {
    args: MediaToolLoopArgs;
    state: MediaLoopState;
    options: ExecutionOptions;
    definitions: readonly ToolDefinitionDto[];
    signal: AbortSignal | undefined;
  }): Promise<LlmResponse> {
    const { args, state, options, definitions, signal } = input;
    let toolChoice = ToolChoiceMode.AUTO;
    let asked: LlmResponse | undefined;
    for (let round = 1; round <= MEDIA_TOOL_MAX_ROUNDS; round += 1) {
      // The deadline passed: the caller has already given up, so there is no answer to write.
      args.context.callAbortSignal?.throwIfAborted();
      // Stop pressed: no further model round.
      if (isAbortedSignal(signal) || state.cancelled) {
        return this.stoppedAnswer(args.planRefusal(), state);
      }
      const before = asked;
      const response = await this.modelRound(args, state, round, signal, {
        ...options,
        toolCatalog: definitions,
        toolChoice,
      }).catch((error: unknown) => this.keepMade(args, state, before, error));
      const outcome = classifyModelTurn(response);
      if (outcome.kind !== ModelTurnKind.TOOL_REQUEST) {
        // The model announced media no tool made: one retry that forces the tool; if it still
        // announces, `finish` strips the claim. A reply never claims media that does not exist.
        // A stopped reply is never retried: Stop means no further paid call.
        if (
          outcome.kind !== ModelTurnKind.CANCELLED &&
          !state.claimRetried &&
          this.isFalseClaim(response, state.generations)
        ) {
          state.claimRetried = true;
          toolChoice = ToolChoiceMode.REQUIRED;
          state.context = this.withClaimRetryNote(state.context);
          continue;
        }
        return this.finish(response, state);
      }
      toolChoice = ToolChoiceMode.AUTO;
      // Before the call runs: media can take minutes, and nothing it claims exists yet.
      this.keepSaid(args, state, response);
      asked = response;
      const turn = await this.executeCalls(args, state, outcome.toolCalls, signal);
      args.context.callAbortSignal?.throwIfAborted();
      state.context = {
        ...state.context,
        toolTurns: [
          ...(state.context.toolTurns ?? []),
          { ...turn, assistantText: response.content },
        ],
      };
      const early = this.earlyAnswer(args, state, response);
      if (early !== undefined) return early;
    }
    args.context.callAbortSignal?.throwIfAborted();
    // Still asking for tools after the cap: stop offering them and ask for the answer.
    const finalResponse = await args
      .callModel({
        round: MEDIA_TOOL_MAX_ROUNDS,
        context: state.context,
        options: { ...options, toolCatalog: definitions, toolChoice: ToolChoiceMode.NONE },
      })
      .catch((error: unknown) => this.keepMade(args, state, asked, error));
    return this.finish(finalResponse, state);
  }

  /**
   * A model round that failed. Once something was made the turn must not fail: the fallback chain
   * would answer it again on another model and throw the card of a paid video away.
   */
  private keepMade(
    args: MediaToolLoopArgs,
    state: MediaLoopState,
    asked: LlmResponse | undefined,
    error: unknown,
  ): LlmResponse {
    if (isAbortedSignal(args.context.callAbortSignal)) throw error;
    if (asked === undefined || !this.hasMade(state.generations)) throw error;
    this.logger.warn(
      `keepMade: the round after the media failed - ${error instanceof Error ? error.message : 'error'}`,
    );
    return { ...asked, content: '', toolCalls: undefined };
  }

  private hasMade(generations: readonly MediaGenerationRef[]): boolean {
    return generations.some((made) => made.status !== MediaGenerationState.FAILED);
  }

  /** The reply of a turn that made something and then said nothing, in the user's language. */
  private withMadeText(response: LlmResponse, state: MadeMediaState): LlmResponse {
    if (!this.hasMade(state.generations) || !isProviderErrorResponse(response.content)) {
      return response;
    }
    const text = latestUserTurnText(state.context.threadMessages) ?? '';
    const locale = linkReplyLocale(harnessLanguageOf(text) ?? 'en', text);
    const content = state.generations.some((made) => made.kind === MediaKind.VIDEO_PROJECT)
      ? videoProjectReply(locale, 'planned', 0)
      : (Reflect.get(MEDIA_MADE_NOTES, locale) as string);
    return { ...response, content };
  }

  /** The answer that ends the loop right after a tool step, or undefined when the model gets the results. */
  private earlyAnswer(
    args: MediaToolLoopArgs,
    state: MediaLoopState,
    response: LlmResponse,
  ): LlmResponse | undefined {
    // Stop pressed: no further paid model call for an answer nobody is waiting for.
    if (state.cancelled) return this.stoppedAnswer(response, state);
    // The content check said no, or did not answer: the notice is the answer, with no further paid call.
    if (state.contentRefusal !== undefined) {
      return this.refusedAnswer(response, state.contentRefusal, state);
    }
    // A plan refusal on a clear single-lane request shows the existing upgrade notice. After something was made
    // the model says it instead: the notice alone would throw the card away.
    return state.planDenied && !this.hasMade(state.generations) && this.showsPlanNotice(args)
      ? { ...args.planRefusal(), ...answerSegmentsField(state.segments) }
      : undefined;
  }

  /**
   * One model round. A model that cannot take tools at all (the request is refused when it
   * carries them) must not turn a media-word message into an error, so a failure on the FIRST
   * round retries once without tools and answers as plain chat.
   */
  private async modelRound(
    args: MediaToolLoopArgs,
    state: MediaLoopState,
    round: number,
    signal: AbortSignal | undefined,
    options: ExecutionOptions,
  ): Promise<LlmResponse> {
    try {
      return await args.callModel({ round: round - 1, context: state.context, options });
    } catch (error: unknown) {
      if (isAbortedSignal(args.context.callAbortSignal)) throw error;
      if (round !== 1 && !state.claimRetried) throw error;
      this.logger.warn(
        `modelRound: first round with media tools failed, answering without them - ${error instanceof Error ? error.message : 'error'}`,
      );
      const { toolCatalog: _catalog, toolChoice: _choice, ...plain } = options;
      return this.answerWithoutToolRound(args, state, plain, signal);
    }
  }

  /**
   * The model took the request only without tools, so it cannot make what was asked and tends to say it has no
   * tool. It writes the rest of the request, and the direct make puts the media beside it under its own gates.
   */
  private async answerWithoutToolRound(
    args: MediaToolLoopArgs,
    state: MediaLoopState,
    options: ExecutionOptions,
    signal: AbortSignal | undefined,
  ): Promise<LlmResponse> {
    const context = { ...state.context, systemPrompt: args.context.systemPrompt };
    const text = latestUserTurnText(args.context.threadMessages) ?? '';
    const asksMedia = this.directKind(args.context, text) !== undefined;
    const answer = await args.callModel({
      round: 0,
      context: asksMedia ? besideMediaContext(context) : context,
      options,
    });
    if (!asksMedia || answer.finishReason === 'cancelled') return answer;
    const made = await this.answerWithoutTools({
      context: args.context,
      provider: answer.provider,
      model: answer.model,
      startTime: Date.now(),
      stopSignal: signal,
      ...(args.directorModel === undefined ? {} : { directorModel: args.directorModel }),
    });
    if (made === undefined) return answer;
    state.generations.splice(0, state.generations.length, ...(made.mediaGenerations ?? []));
    if (takesTextBesideMedia(made)) return joinMediaAnswer(made, answer);
    return {
      ...answer,
      content: made.content,
      ...(made.imageMaskRefusal === undefined ? {} : { imageMaskRefusal: made.imageMaskRefusal }),
    };
  }

  private async executeCalls(
    args: MediaToolLoopArgs,
    state: MediaLoopState,
    calls: readonly NormalizedToolCall[],
    signal: AbortSignal | undefined,
  ): Promise<Omit<ToolTurn, 'assistantText'>> {
    const results: ToolTurn['results'][number][] = [];
    for (const call of calls) {
      const outcome = await this.executeCall(args, state, call, signal);
      results.push({
        callId: call.callId,
        content: fencePluginResult({
          pluginSlug: MEDIA_TOOL_FENCE_SOURCE,
          toolName: call.toolName,
          content: outcome.content,
        }),
        isError: outcome.isError,
      });
    }
    return {
      calls: calls.map(toToolTurnCall),
      results,
    };
  }

  private async executeCall(
    args: MediaToolLoopArgs,
    state: MediaLoopState,
    call: NormalizedToolCall,
    signal: AbortSignal | undefined,
  ): Promise<MediaCallOutcome> {
    const kind = mediaKindOfTool(call.toolName);
    if (kind === undefined) return this.failure('TOOL_NOT_OFFERED', MEDIA_RESULT_HINT_UNKNOWN_TOOL);
    if (state.cancelled || isAbortedSignal(signal)) {
      state.cancelled = true;
      return this.failure('CANCELLED', MEDIA_RESULT_HINT_CANCELLED);
    }
    if (state.planDenied) return this.failure('PLAN', MEDIA_RESULT_HINT_PLAN);
    if (state.planLimitReached) return this.planLimitOutcome(state);
    if (state.contentRefusal !== undefined) {
      return this.failure(state.contentRefusal, MEDIA_RESULT_HINT_FAILED);
    }
    // The per-answer call cap is the registry setting chat.mediaToolCallsPerAnswer, read at the moment of use.
    const callsPerAnswer = readChatSetting(
      this.settings,
      chatSettingsRegistry.settings.mediaToolCallsPerAnswer,
    );
    if (state.callsMade >= callsPerAnswer || !this.takeBudget(state.turnKey)) {
      return this.failure('LIMIT', MEDIA_RESULT_HINT_BUDGET);
    }
    const parsed = parseMediaToolArgs(kind, call.arguments);
    if (!parsed.ok) return this.failure('ARGUMENTS_INVALID', parsed.message);
    state.callsMade += 1;
    return this.generate(args, state, parsed.args, signal);
  }

  /**
   * One tool call: tries the target(s) in order. A provider-side failure (quota, auth, 5xx, a
   * provider that is down) moves on to the next cloud provider, up to the attempt cap; a model the
   * user named is tried alone; credit and plan errors stop at once. Local providers are never tried.
   */
  private async generate(
    args: MediaToolLoopArgs,
    state: MediaLoopState,
    requested: MediaToolArgs,
    signal: AbortSignal | undefined,
  ): Promise<MediaCallOutcome> {
    const family = mediaFamily(requested.kind);
    if (state.earlier?.some((made) => mediaFamily(made.kind) === family) === true) {
      return {
        isError: false,
        content: JSON.stringify({ status: 'completed', hint: MEDIA_RESULT_HINT_ALREADY_MADE }),
      };
    }
    // The video carries its own voice: a second, separate voice-over would be charged for nothing.
    if (
      requested.kind === MediaKind.AUDIO &&
      requested.audioKind !== 'MUSIC' &&
      authoritativeTurnIntent(args.context.turnIntent)?.kind === 'VIDEO'
    ) {
      return this.failure('PART_OF_VIDEO', MEDIA_RESULT_HINT_PART_OF_VIDEO);
    }
    const outcome = await this.make(args, state, requested, signal);
    this.remember(state);
    return outcome;
  }

  private async make(
    args: MediaToolLoopArgs,
    state: MediaLoopState,
    requested: MediaToolArgs,
    signal: AbortSignal | undefined,
  ): Promise<MediaCallOutcome> {
    const toolArgs = withAskedClipWishes(requested, args.context);
    const project = await this.videoProjects?.fromToolCall(
      args.context,
      toolArgs,
      state.generations,
      args.directorModel,
    );
    // A video project is one per turn by its own key; everything else is claimed for this delivery.
    if (project === undefined && (await claimTurnCharge(TurnChargeKind.MEDIA)) === false) {
      state.refusedCode = 'ALREADY_STARTED';
      return this.failure('ALREADY_STARTED', MEDIA_RESULT_HINT_ALREADY_MADE);
    }
    if (project !== undefined) {
      state.generations.push(...project.generations);
      state.contentRefusal ??= project.contentRefusal;
      return project.outcome;
    }
    const userText = latestUserTurnText(args.context.threadMessages);
    const { targets, denied } = await this.targetsFor(args.context.userId, toolArgs, userText);
    if (denied) return this.failure('MODEL_NOT_IN_PLAN', MEDIA_RESULT_HINT_MODEL_DENIED);
    if (targets.length === 0) {
      return this.failure('NO_MODEL', MEDIA_RESULT_HINT_NO_MODEL);
    }
    let last: MediaCallOutcome = this.failure('SERVICE_UNAVAILABLE', MEDIA_RESULT_HINT_FAILED);
    for (const [index, target] of targets.entries()) {
      // Stop pressed: no further provider attempt, ever.
      if (isAbortedSignal(signal)) return this.cancelledOutcome(state, args.context);
      const attempt = await this.attempt({
        args,
        state,
        toolArgs,
        target,
        signal,
        isLast: index === targets.length - 1,
      });
      if (attempt.done) return attempt.outcome;
      // A request aborted by Stop looks like an outage; it must not start the next provider.
      if (isAbortedSignal(signal)) return this.cancelledOutcome(state, args.context);
      last = attempt.outcome;
    }
    return last;
  }

  /**
   * The targets one call may try. A model the user named is honored alone and ONLY if their plan
   * allows it (a refused model returns `denied` and never falls back to another model); an unlisted
   * name falls back to the shared classifiers, which are access-checked the same way. Otherwise the
   * user's catalog gives the best plan-allowed model per provider, cheapest first; when the
   * catalog or plan lookup fails, only the constants the plan allows are tried, and none when that
   * cannot be read either. Audio skips the catalog (see below).
   */
  private async targetsFor(
    userId: string,
    toolArgs: MediaToolArgs,
    userText: string | undefined,
  ): Promise<{ targets: MediaTarget[]; denied: boolean }> {
    const fallback = resolveMediaTargets(toolArgs, userText);
    const named = toolArgs.model?.trim() ?? '';
    const userNamedIt =
      named.length > 0 && (userText ?? '').toLowerCase().includes(named.toLowerCase());
    if (userNamedIt) return this.namedTargets(userId, toolArgs.kind, named, fallback);
    // Audio never reads the picker catalog: it would list OpenAI speech (closing 2027-01-06) and
    // old Lyria clips. image-service owns the voice list and the music models, in order.
    if (toolArgs.kind === MediaKind.AUDIO) return { targets: fallback, denied: false };
    const candidates = await this.catalog?.candidates(userId, toolArgs.kind, toolArgs.audioKind);
    return { targets: candidates ?? (await this.allowedOf(userId, fallback)), denied: false };
  }

  /** The targets the user's plan allows, asked under their connector. Without an answer: none. */
  private async allowedOf(
    userId: string,
    targets: readonly MediaTarget[],
    unnamedModel = '',
  ): Promise<MediaTarget[]> {
    const { catalog } = this;
    // Only a hand-built spec has no catalog: the module always provides it.
    if (catalog === undefined) return [...targets];
    const allowed = await Promise.all(
      targets.map(({ provider, model }) =>
        catalog.isAllowed(
          userId,
          provider.replace(/^(?:IMAGE|VIDEO|AUDIO)_/u, ''),
          model ?? unnamedModel,
        ),
      ),
    );
    return targets.filter((_, index) => allowed.at(index) === true);
  }

  private async namedTargets(
    userId: string,
    kind: MediaKind,
    named: string,
    fallback: MediaTarget[],
  ): Promise<{ targets: MediaTarget[]; denied: boolean }> {
    if (this.catalog === undefined) return { targets: fallback, denied: false };
    const lookup = await this.catalog.findNamed(userId, kind, named);
    if (lookup.status === 'found') return { targets: [lookup.target], denied: false };
    if (lookup.status === 'denied') return { targets: [], denied: true };
    // Not in the catalog: every fallback target still has to pass the plan check, so an unknown
    // name can never reach a model the plan does not allow.
    const targets = await this.allowedOf(userId, fallback, named);
    return { targets, denied: targets.length === 0 };
  }

  private async attempt(input: {
    args: MediaToolLoopArgs;
    state: MediaLoopState;
    toolArgs: MediaToolArgs;
    target: MediaTarget;
    signal: AbortSignal | undefined;
    isLast: boolean;
  }): Promise<{ done: boolean; outcome: MediaCallOutcome }> {
    const { args, state, toolArgs, target, signal, isLast } = input;
    const lastUser = this.lastRealUser(args.context);
    const started = await startMedia(
      toMediaStartRequest(toolArgs, target, {
        userId: args.context.userId,
        threadId: lastUser?.threadId,
        userMessageId: lastUser?.id,
      }),
      signal,
    );
    if (!started.ok) {
      if (isAbortedSignal(signal)) {
        return { done: true, outcome: this.cancelledOutcome(state, args.context) };
      }
      // A content refusal is about the words, not the provider: another one is never tried.
      const stops =
        MEDIA_CHAIN_STOP_REASONS.has(started.reason) || started.contentRefusal !== undefined;
      return { done: stops || isLast, outcome: this.startFailure(state, started) };
    }
    const poll = kindEntry(MEDIA_POLL, toolArgs.kind);
    const outcome = await awaitMedia(toolArgs.kind, started.id, {
      pollMs: poll.pollMs,
      maxPolls: poll.maxPolls,
      signal,
    });
    if (outcome.state === 'cancelled' || isAbortedSignal(signal)) {
      // Stop ends the wait AND the generation: ask the service to cancel it so no row stays RUNNING.
      await cancelMedia(toolArgs.kind, started.id, args.context.userId);
      return { done: true, outcome: this.cancelledOutcome(state, args.context) };
    }
    if (outcome.state === 'failed' && !isLast && this.isProviderFailure(outcome.snapshot)) {
      this.logger.warn(
        `attempt: ${target.provider} failed (${outcome.snapshot.errorCode ?? 'unknown'}), trying the next provider`,
      );
      return {
        done: false,
        outcome: this.failure(
          outcome.snapshot.errorCode ?? 'GENERATION_FAILED',
          MEDIA_RESULT_HINT_FAILED,
        ),
      };
    }
    return { done: true, outcome: this.report(state, toolArgs, started, outcome) };
  }

  /** A failure the next provider could avoid: not a plan or credit refusal. */
  private isProviderFailure(snapshot: MediaSnapshot): boolean {
    const code = snapshot.errorCode ?? 'GENERATION_FAILED';
    return (
      code !== MEDIA_PLAN_LIMIT_ERROR_CODE &&
      !MEDIA_PLAN_ERROR_CODES.has(code) &&
      !MEDIA_CREDIT_ERROR_CODES.has(code)
    );
  }

  /** The monthly plan limit: said plainly, and nothing more is started in this answer. */
  private planLimitOutcome(state: MediaLoopState): MediaCallOutcome {
    state.planLimitReached = true;
    return this.failure('PLAN_LIMIT', MEDIA_RESULT_HINT_PLAN_LIMIT);
  }

  /** The saved reply of a stopped turn: never empty, or the upstream retry would run the loop again. */
  private stoppedAnswer(base: LlmResponse, state: MediaLoopState): LlmResponse {
    const { planFeatureRefusal: _refusal, ...rest } = base;
    return {
      ...rest,
      content: MEDIA_STOPPED_TEXT,
      toolCalls: undefined,
      finishedForTools: false,
      ...(state.generations.length === 0 ? {} : { mediaGenerations: state.generations }),
      ...answerSegmentsField(state.segments),
    };
  }

  /** The turn's reply when the content check refused: the code rides on it, so the chat shows a translated notice. */
  private refusedAnswer(
    base: LlmResponse,
    code: ImageMaskRefusalCode,
    state: MediaLoopState,
  ): LlmResponse {
    const startTime = Date.now() - base.latencyMs;
    return {
      ...base,
      ...imageMaskRefusalResponse(code, base.provider, base.model, startTime, base.usedFallback),
      ...this.afterResultRefusal(code, state.generations),
      toolCalls: undefined,
      finishedForTools: false,
      ...(state.generations.length === 0 ? {} : { mediaGenerations: state.generations }),
      ...answerSegmentsField(state.segments),
    };
  }

  /** Something was already made and charged: the refusal speaks about the rest only. */
  private afterResultRefusal(
    code: ImageMaskRefusalCode,
    generations: readonly MediaGenerationRef[],
  ): Partial<LlmResponse> | undefined {
    if (!this.hasMade(generations)) return undefined;
    return {
      content: MEDIA_REFUSAL_AFTER_RESULT_TEXT.get(code) ?? '',
      imageMaskRefusal: { code, afterResult: true },
    };
  }

  private wasCancelled(turnKey: string): boolean {
    const expires = this.cancelledTurns.get(turnKey);
    return expires !== undefined && expires > Date.now();
  }

  private cancelledOutcome(state: MediaLoopState, context: AssembledContext): MediaCallOutcome {
    state.cancelled = true;
    // Only a Stop stops the turn. One lane timing out must not stop the other lanes of the same message.
    if (!isAbortedSignal(context.callAbortSignal)) {
      this.cancelledTurns.set(state.turnKey, Date.now() + MEDIA_CANCELLED_TURN_TTL_MS);
    }
    return this.failure('CANCELLED', MEDIA_RESULT_HINT_CANCELLED);
  }

  private startFailure(
    state: MediaLoopState,
    started: Extract<MediaStartOutcome, { ok: false }>,
  ): MediaCallOutcome {
    if (started.contentRefusal !== undefined) {
      state.contentRefusal = started.contentRefusal;
      return this.failure(started.contentRefusal, MEDIA_RESULT_HINT_FAILED);
    }
    if (started.reason === 'PLAN') {
      state.planDenied = true;
      return this.failure('PLAN', MEDIA_RESULT_HINT_PLAN);
    }
    state.refusedCode = started.reason;
    if (started.reason === 'PLAN_LIMIT') return this.planLimitOutcome(state);
    if (started.reason === 'PAYMENT') {
      return this.failure(
        'CREDIT',
        'The user does not have enough credit for this media. Say so briefly; do not retry.',
      );
    }
    return this.failure(
      started.reason === 'REJECTED' ? 'REJECTED' : 'SERVICE_UNAVAILABLE',
      MEDIA_RESULT_HINT_FAILED,
    );
  }

  private report(
    state: MediaLoopState,
    toolArgs: MediaToolArgs,
    started: Extract<MediaStartOutcome, { ok: true }>,
    outcome: MediaAwaitOutcome,
  ): MediaCallOutcome {
    const ref = (status: MediaGenerationRef['status']): MediaGenerationRef => ({
      kind: toolArgs.kind,
      id: started.id,
      status,
      prompt: toolArgs.prompt.slice(0, MEDIA_PROMPT_CARD_CHARS),
    });
    if (outcome.state === 'cancelled') {
      state.cancelled = true;
      return this.failure('CANCELLED', MEDIA_RESULT_HINT_CANCELLED);
    }
    if (outcome.state === 'failed') {
      return this.reportFailed(state, ref(MediaGenerationState.FAILED), outcome.snapshot);
    }
    if (outcome.state === 'timeout') {
      state.generations.push(ref(MediaGenerationState.IN_PROGRESS));
      return this.success(
        MediaGenerationState.IN_PROGRESS,
        toolArgs,
        started,
        outcome.snapshot,
        MEDIA_RESULT_HINT_PENDING,
      );
    }
    state.generations.push(ref(MediaGenerationState.COMPLETED));
    return this.success(
      MediaGenerationState.COMPLETED,
      toolArgs,
      started,
      outcome.snapshot,
      MEDIA_RESULT_HINT_READY,
    );
  }

  /** Compact JSON for the model: ids and facts, never the bytes and never a link. */
  private success(
    status: MediaGenerationState,
    toolArgs: MediaToolArgs,
    started: Extract<MediaStartOutcome, { ok: true }>,
    snapshot: MediaSnapshot | undefined,
    hint: string,
  ): MediaCallOutcome {
    return {
      isError: false,
      content: JSON.stringify({
        status,
        id: started.id,
        kind: toolArgs.kind,
        provider: started.provider,
        model: snapshot?.model ?? started.model,
        ...(snapshot?.mimeType === undefined ? {} : { mimeType: snapshot.mimeType }),
        ...(snapshot?.durationSec === undefined ? {} : { durationSec: snapshot.durationSec }),
        description: `${toolArgs.kind} made from: ${toolArgs.prompt.slice(0, 120)}`,
        hint,
      }),
    };
  }

  private failure(code: string, hint: string, detail?: string): MediaCallOutcome {
    return {
      isError: true,
      content: JSON.stringify({
        status: 'error',
        code,
        ...(detail === undefined
          ? {}
          : { detail: sanitizePluginText(detail, MEDIA_RESULT_TEXT_MAX_CHARS) }),
        hint,
      }),
    };
  }

  /** One generation off the per-message budget (all Compare lanes share it); false when spent. */
  private takeBudget(key: string): boolean {
    const now = Date.now();
    if (this.turnUsage.size > MEDIA_TOOL_TURN_BUDGET_MAX_KEYS) {
      for (const [stored, entry] of this.turnUsage) {
        if (entry.expiresAt <= now) this.turnUsage.delete(stored);
      }
      if (this.turnUsage.size > MEDIA_TOOL_TURN_BUDGET_MAX_KEYS) this.turnUsage.clear();
    }
    const entry = this.turnUsage.get(key);
    const used = entry === undefined || entry.expiresAt <= now ? 0 : entry.used;
    // The per-message budget is the registry setting chat.mediaToolTurnBudget, read at the moment of use.
    const budget = readChatSetting(
      this.settings,
      chatSettingsRegistry.settings.mediaToolTurnBudget,
    );
    if (used >= budget) return false;
    this.turnUsage.set(key, { used: used + 1, expiresAt: now + MEDIA_TOOL_TURN_BUDGET_TTL_MS });
    return true;
  }

  private withInstructions(context: AssembledContext): AssembledContext {
    const block = `${MEDIA_TOOLS_INSTRUCTION}\n\n${PLUGIN_UNTRUSTED_RESULTS_INSTRUCTION}`;
    const existing = context.systemPrompt;
    return {
      ...context,
      systemPrompt: existing === null || existing.length === 0 ? block : `${existing}\n\n${block}`,
    };
  }

  /** A failed generation keeps a card (failure state, retry); plan and credit say why plainly. */
  private reportFailed(
    state: MediaLoopState,
    failedRef: MediaGenerationRef,
    snapshot: MediaSnapshot,
  ): MediaCallOutcome {
    state.generations.push(failedRef);
    const code = snapshot.errorCode ?? 'GENERATION_FAILED';
    if (MEDIA_PLAN_ERROR_CODES.has(code)) {
      state.planDenied = true;
      return this.failure('PLAN', MEDIA_RESULT_HINT_PLAN);
    }
    if (code === MEDIA_PLAN_LIMIT_ERROR_CODE) return this.planLimitOutcome(state);
    return MEDIA_CREDIT_ERROR_CODES.has(code)
      ? this.failure('CREDIT', MEDIA_RESULT_HINT_CREDIT)
      : this.failure(code, MEDIA_RESULT_HINT_FAILED, snapshot.errorMessage);
  }

  /** Only a single-lane chat turn with a clear media request swaps the answer for the notice. */
  private showsPlanNotice(args: MediaToolLoopArgs): boolean {
    return (
      (args.context.platformSurface ?? ChatSurface.CHAT) === ChatSurface.CHAT &&
      isClearMediaRequest(args.context, latestUserTurnText(args.context.threadMessages) ?? '')
    );
  }

  private isFalseClaim(response: LlmResponse, generations: readonly MediaGenerationRef[]): boolean {
    return (
      claimsMedia(response.content) &&
      !generations.some((generation) => generation.status !== MediaGenerationState.FAILED)
    );
  }

  private withClaimRetryNote(context: AssembledContext): AssembledContext {
    const existing = context.systemPrompt;
    return {
      ...context,
      systemPrompt:
        existing === null || existing.length === 0
          ? MEDIA_CLAIM_RETRY_INSTRUCTION
          : `${existing}\n\n${MEDIA_CLAIM_RETRY_INSTRUCTION}`,
    };
  }

  /** Strips a claim of made media from a reply when no tool result backs it. */
  private withoutFalseClaim(
    response: LlmResponse,
    generations: readonly MediaGenerationRef[],
  ): LlmResponse {
    if (!this.isFalseClaim(response, generations)) return response;
    const stripped = stripMediaClaims(response.content);
    this.logger.warn('withoutFalseClaim: reply claimed media no tool produced, claim removed');
    return { ...response, content: stripped.length > 0 ? stripped : MEDIA_CLAIM_REMOVED_TEXT };
  }

  /** Keeps what a tool turn said as its own bubble, minus any claim of media nothing has made. */
  private keepSaid(args: MediaToolLoopArgs, state: MediaLoopState, response: LlmResponse): void {
    keepAnswerSegment({
      segments: state.segments,
      content: this.isFalseClaim(response, state.generations)
        ? stripMediaClaims(response.content)
        : response.content,
      context: args.context,
      threadId: this.lastRealUser(args.context)?.threadId,
      stream: this.stream,
    });
  }

  private finish(rawResponse: LlmResponse, state: MediaLoopState): LlmResponse {
    const response = this.withMadeText(
      this.withoutFalseClaim(rawResponse, state.generations),
      state,
    );
    return {
      ...response,
      // Calls the last round asked for are never run: the answer is what is returned.
      toolCalls: undefined,
      finishedForTools: false,
      ...(state.generations.length === 0 ? {} : { mediaGenerations: state.generations }),
      ...answerSegmentsField(state.segments),
    };
  }
}
