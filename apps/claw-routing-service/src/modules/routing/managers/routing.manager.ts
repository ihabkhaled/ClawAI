import { randomUUID } from 'node:crypto';
import { Injectable, Logger, Optional } from '@nestjs/common';
import { LocalModelRole, type TurnIntentPayload } from '@claw/shared-types';
import {
  classifyImageIntent,
  hasAttachedImageMime,
  imageEditModelFor,
  imageEditProviders,
  inferImageCapabilityProvider,
  modelCanCallMediaTools,
  MultimodalImageIntent,
  resolveImageCapabilityProvider,
  resolveVideoCapabilityProvider,
  supportsImageEdit,
} from '@claw/shared-utilities';
import { RouterProvider, RoutingMode } from '../../../generated/prisma';
import { ComplexityClass } from '../../../common/enums/complexity-class.enum';
import { matchKeyword, recordGet } from '../../../common/utilities';
import { RoutingPoliciesRepository } from '../repositories/routing-policies.repository';
import { OllamaRouterManager } from './ollama-router.manager';
import { PromptBuilderManager } from './prompt-builder.manager';
import { ComplexityClassifierManager } from './complexity-classifier.manager';
import { CapabilityRouterManager } from './capability-router.manager';
import { ImageDetectionManager } from './image-detection.manager';
import { CloudRouterManager } from './cloud-router.manager';
import { CloudRouterEligibilityManager } from './cloud-router-eligibility.manager';
import { CloudRouterPromptManager } from './cloud-router-prompt.manager';
import { NamedModelRequestManager } from './named-model-request.manager';
import { TurnIntentManager } from './turn-intent.manager';
import { SpeedModeRouterManager } from './speed-mode-router.manager';
import type { SpeedDecisionShape, SpeedMode } from '../types/speed-mode.types';
import { PLAN_SUBSTITUTE_FALLBACK_LIMIT } from '../constants/plan-gate.constants';
import type { NamedModelSlot } from '../types/named-model-request.types';
import type { PickedModelKind, TurnIntentAnswer, TurnIntentSlot } from '../types/turn-intent.types';
import { TURN_INTENT_PICK_OVERRIDE_MIN_CONFIDENCE } from '../constants/turn-intent.constants';
import {
  heuristicTurnIntentPayload,
  modelTurnIntentPayload,
  wordsTurnIntentPayload,
} from '../utilities/turn-intent.utility';
import type { EligibleDeploymentRecord } from '../types/model-deployment.types';
import type { RouterDecisionPayload } from '../types/router-inference.types';
import { PROVIDER_INFERENCE_RULES } from '../constants/provider-inference.constants';
import type { ProviderInferenceRule } from '../types/provider-inference.types';
import type { ComplexityClassification } from '../types/complexity.types';
import type { ExplanationFactor, RoutingExplanation } from '../types/explanation.types';
import {
  BUSINESS_KEYWORDS,
  CATEGORY_LATENCY_SLA_MS,
  CLOUD_MODEL_CHEAP,
  CLOUD_MODEL_DEFAULT,
  CLOUD_MODEL_FAST,
  CLOUD_MODEL_GEMINI_DEFAULT,
  CLOUD_MODEL_GROK_DEFAULT,
  CLOUD_MODEL_OLLAMA_DEFAULT,
  CLOUD_MODEL_OLLAMA_SECONDARY,
  CLOUD_MODEL_REASONING,
  CLOUD_PROVIDER_ANTHROPIC,
  CLOUD_PROVIDER_GEMINI,
  CLOUD_PROVIDER_GROK,
  CLOUD_PROVIDER_OLLAMA,
  CLOUD_PROVIDER_OPENAI,
  CODING_KEYWORDS,
  CONFIDENCE_CATEGORY_KEYWORD,
  CONFIDENCE_HEURISTIC_FALLBACK,
  CONFIDENCE_PRIVACY_ENFORCED,
  CREATIVE_WRITING_KEYWORDS,
  CUSTOMER_SUPPORT_KEYWORDS,
  DATA_ANALYSIS_KEYWORDS,
  DESIGN_KEYWORDS,
  EDUCATION_KEYWORDS,
  ENGINEERING_KEYWORDS,
  EXECUTIVE_KEYWORDS,
  FILE_GENERATION_PROVIDER,
  FINANCE_KEYWORDS,
  GOVERNMENT_KEYWORDS,
  HOSPITALITY_KEYWORDS,
  HR_KEYWORDS,
  IMAGE_MODEL_IMAGEN,
  IMAGE_MODEL_OPENAI,
  IMAGE_MODEL_SD_LOCAL,
  IMAGE_PROVIDER_GEMINI,
  IMAGE_PROVIDER_GROK,
  IMAGE_PROVIDER_LOCAL,
  IMAGE_PROVIDER_OPENAI,
  INFRASTRUCTURE_KEYWORDS,
  LEGAL_KEYWORDS,
  LOCAL_MODEL_DEFAULT,
  LOCAL_PROVIDER,
  LOGISTICS_KEYWORDS,
  MEDIA_KEYWORDS,
  MEDICAL_KEYWORDS,
  MODEL_RESOURCE_PREFIX_PATTERN,
  MULTI_INTENT_CONFIDENCE_DOUBLE,
  MULTI_INTENT_CONFIDENCE_MULTI,
  MULTI_INTENT_CONFIDENCE_SINGLE,
  MULTI_INTENT_PRIORITY,
  OPERATIONS_KEYWORDS,
  PRIVACY_KEYWORDS,
  PROVIDER_COST_PER_1M_TOKENS,
  REAL_ESTATE_KEYWORDS,
  REASONING_KEYWORDS,
  RESEARCH_KEYWORDS,
  SALES_KEYWORDS,
  SCIENCE_KEYWORDS,
  SECURITY_KEYWORDS,
  SPEED_MODE_UNPRICED_REASON_TAG,
  SUSTAINABILITY_KEYWORDS,
  THINKING_KEYWORDS,
  TRANSLATION_KEYWORDS,
  VIDEO_AUDIO_KEYWORDS,
} from '../constants/routing.constants';
import type { InstalledModelInfo } from '../types/installed-model.types';
import {
  buildPrivacyRefusalDecision,
  isRouterOnlyLocalModel,
  onPremiseModels,
} from '../utilities/local-only-routing.utility';
import { detectFileIntent } from '../utilities/file-intent.utility';
import { routerModelFromAttempts } from '../utilities/router-model-label.utility';
import { modalityFitReasonTag } from '../utilities/modality-fit.utility';
import {
  type FallbackEntry,
  type HeuristicState,
  type ModeHandler,
  type MultiIntentResult,
  type RouterDecisionSnapshot,
  type RoutingContext,
  type RoutingDecisionResult,
  type RoutingPolicy,
} from '../types/routing.types';

@Injectable()
export class RoutingManager {
  private readonly logger = new Logger(RoutingManager.name);

  constructor(
    private readonly policiesRepository: RoutingPoliciesRepository,
    private readonly ollamaRouter: OllamaRouterManager,
    private readonly promptBuilder: PromptBuilderManager,
    private readonly complexityClassifier: ComplexityClassifierManager,
    private readonly capabilityRouter: CapabilityRouterManager,
    private readonly imageDetection: ImageDetectionManager,
    private readonly cloudRouter: CloudRouterManager,
    private readonly cloudRouterEligibility: CloudRouterEligibilityManager,
    private readonly cloudRouterPrompt: CloudRouterPromptManager,
    private readonly namedModelRequest: NamedModelRequestManager,
    // @Optional(): specs that build the manager by hand pass ten arguments, and
    // a missing classifier means "keywords decide" — today's behaviour.
    @Optional() private readonly turnIntent?: TurnIntentManager,
    // Absent, or nothing priced: the speed modes are decided as AUTO.
    @Optional() private readonly speedRouter?: SpeedModeRouterManager,
  ) {}

  async evaluateRoute(context: RoutingContext): Promise<RoutingDecisionResult> {
    const start = Date.now();
    const complexity = this.complexityClassifier.classify(context.message);
    const namedModelSlot: NamedModelSlot = {};
    const turnIntentSlot: TurnIntentSlot = {};
    const enrichedContext = { ...context, complexity, namedModelSlot, turnIntentSlot };

    const decided = await this.doEvaluate(enrichedContext);
    const result = this.withTurnIntent(decided, turnIntentSlot.payload);

    return {
      ...result,
      // A model the user named that could not answer: the answer says so.
      ...(namedModelSlot.notice === undefined ? {} : { namedModelNotice: namedModelSlot.notice }),
      complexityClass: complexity.class,
      explanation: this.buildExplanation(result, complexity),
      routingDurationMs: Date.now() - start,
    };
  }

  private async doEvaluate(context: RoutingContext): Promise<RoutingDecisionResult> {
    this.logger.log(
      `doEvaluate: starting for thread ${context.threadId ?? 'none'}, userMode=${context.userMode ?? 'AUTO'}, complexity=${context.complexity?.class ?? 'unknown'}`,
    );
    const mode = await this.resolveRoutingMode(context);
    return this.dispatchByMode(mode, context);
  }

  private async resolveRoutingMode(context: RoutingContext): Promise<RoutingMode> {
    const explicitUserMode =
      context.userMode !== undefined &&
      context.userMode !== null &&
      context.userMode !== RoutingMode.AUTO;
    const policies = explicitUserMode ? [] : await this.policiesRepository.findActivePolicies();
    const policyOverride = explicitUserMode ? null : this.applyPolicies(policies, context);
    const mode = policyOverride ?? context.userMode ?? RoutingMode.AUTO;
    this.logger.debug(
      `doEvaluate: resolved mode=${mode} (policyOverride=${policyOverride ?? 'none'})`,
    );
    return mode;
  }

  /**
   * Puts the turn intent on the decision (ADR-218) with trace tags. A model
   * intent drops the `keyword_detected` tag a shared image builder adds.
   */
  private withTurnIntent(
    result: RoutingDecisionResult,
    payload: TurnIntentPayload | undefined,
  ): RoutingDecisionResult {
    if (payload === undefined) return result;
    const model = payload.source === 'MODEL';
    const tags = model
      ? result.reasonTags.filter((tag) => tag !== 'keyword_detected')
      : result.reasonTags;
    return {
      ...result,
      reasonTags: [
        ...tags,
        ...(model ? [`intent_model_${payload.kind.toLowerCase()}`] : []),
        ...(payload.pickOverridden === undefined ? [] : ['intent_pick_overridden']),
      ],
      turnIntent: payload,
    };
  }

  private async dispatchByMode(
    mode: RoutingMode,
    context: RoutingContext,
  ): Promise<RoutingDecisionResult> {
    if (mode !== RoutingMode.AUTO) {
      const fileDecision = await this.detectExplicitModeFileRequest(mode, context);
      if (fileDecision) return this.keepPrivacyPromise(mode, fileDecision, context);
    }
    const handler = this.modeHandlers.get(mode);
    return handler ? handler(context) : this.handleAuto(context);
  }

  /**
   * A privacy-first file request needs a model to write the file, so with no local model it is
   * refused like a text turn. A local image route needs no language model and stays.
   */
  private async keepPrivacyPromise(
    mode: RoutingMode,
    decision: RoutingDecisionResult,
    context: RoutingContext,
  ): Promise<RoutingDecisionResult> {
    if (mode !== RoutingMode.PRIVACY_FIRST || decision.selectedProvider === IMAGE_PROVIDER_LOCAL) {
      return decision;
    }
    return (await this.privacyFirstModel(context)) === null
      ? buildPrivacyRefusalDecision()
      : decision;
  }

  /**
   * The local model a privacy-first turn may use, or null when there is none. The evidence is the
   * runtime's own installed list, read now: routing only hears `OLLAMA` is healthy when a model is
   * pulled, so after a restart the health is unknown and the cached list may be stale. It refuses
   * when the runtime is known to be down or too slow, cannot be read, lists nothing, or lists only
   * models that forward to a hosted cloud. `AUTO` unless a forwarding model is installed beside an
   * on-premise one, in which case that one is named so the runtime cannot pick the other.
   */
  private async privacyFirstModel(context: RoutingContext): Promise<string | null> {
    if (
      recordGet(context.runtimeHealth, 'OLLAMA') === false ||
      this.isProviderCircuitOpen(LOCAL_PROVIDER, context)
    ) {
      return null;
    }
    const installed = await this.promptBuilder.fetchInstalledModels();
    const onPremise = onPremiseModels(installed);
    const [first] = onPremise;
    if (first === undefined) return null;
    if (onPremise.length === installed.length) return LOCAL_MODEL_DEFAULT;
    const named =
      onPremise.find((model) => this.isGenericChatModel(model)) ??
      onPremise.find((model) => !isRouterOnlyLocalModel(model)) ??
      first;
    return `${named.name}:${named.tag}`;
  }

  /**
   * A file or image request is one in every mode, not only AUTO (F6,
   * ADR-119). Before this, only handleAuto ran the detectors, so a user who
   * had picked a model — the common case — got the file's text pasted into
   * chat (0/52 live) and "I can't draw" for an image (0/16).
   *
   * - MANUAL_MODEL keeps the user's choice: their model writes the file's
   *   content (`fileWriter`), with the admin FILE_WRITER list behind it.
   * - LOCAL_ONLY / PRIVACY_FIRST keep their mode; chat-service then uses
   *   local file writers only, and an image goes to the local runtime only.
   * - A manual image or file provider, a manual pick with no model (falls
   *   through to AUTO, which detects on its own) and Runtime V2 agent runs
   *   are left alone.
   */
  private async detectExplicitModeFileRequest(
    mode: RoutingMode,
    context: RoutingContext,
  ): Promise<RoutingDecisionResult | null> {
    const manual = mode === RoutingMode.MANUAL_MODEL;
    const writer = manual ? this.manualFileWriter(context) : null;
    if (writer !== null && context.runtimeV2 !== true && this.pickedKindOf(writer) !== 'CHAT') {
      return this.textInsteadOfGenerationPick(context, writer);
    }
    if (!this.explicitModeMayGenerate(manual, writer, context)) return null;
    const localOnly = mode === RoutingMode.LOCAL_ONLY || mode === RoutingMode.PRIVACY_FIRST;
    const decision = await this.detectExplicitModeArtifact(context, localOnly);
    if (!decision) return null;
    const fileWriter =
      decision.selectedProvider === FILE_GENERATION_PROVIDER ? (writer ?? undefined) : undefined;
    this.logger.log(
      `detectExplicitModeFileRequest: mode=${mode} → ${decision.selectedProvider}/${decision.selectedModel} writer=${fileWriter ? `${fileWriter.provider}/${fileWriter.model}` : 'default'}`,
    );
    return {
      ...decision,
      routingMode: mode,
      confidence: manual ? 1.0 : decision.confidence,
      reasonTags: [manual ? 'user_forced' : mode.toLowerCase(), ...decision.reasonTags.slice(1)],
      privacyClass: localOnly ? 'local' : decision.privacyClass,
      ...(fileWriter === undefined ? {} : { fileWriter }),
    };
  }

  /** The picked provider/model of a MANUAL_MODEL send, or null without a model. */
  private manualFileWriter(context: RoutingContext): FallbackEntry | null {
    return this.resolveManualPick(context);
  }

  /**
   * The provider/model a MANUAL_MODEL send actually asked for. An image-OUTPUT
   * model offered under its chat connector (`GROK/grok-imagine-image`,
   * `GEMINI/models/gemini-2.5-flash-image`, `OPENAI/gpt-image-1`) is moved to
   * its `IMAGE_*` capability here, so the decision — and the charge — name the
   * model the user picked. Before this, an image request under GROK was sent to
   * the "best" image provider (Gemini) and billed as Gemini (2026-09-25). The
   * predicate is `@claw/shared-utilities`, the one chat-service applies too.
   */
  private resolveManualPick(context: RoutingContext): FallbackEntry | null {
    const model = context.forcedModel;
    if (!model) return null;
    const provider = context.forcedProvider ?? this.inferProvider(model);
    const imageProvider = resolveImageCapabilityProvider(provider, model) ?? provider;
    if (!imageProvider.startsWith('IMAGE_')) return { provider, model };
    if (imageProvider !== provider) {
      this.logger.log(
        `resolveManualPick: ${provider}/${model} is an image-output model → ${imageProvider} (user's pick kept)`,
      );
    }
    return { provider: imageProvider, model: model.replace(MODEL_RESOURCE_PREFIX_PATTERN, '') };
  }

  /** Runtime V2, a manual pick with no model, or a generation provider: leave alone. */
  private explicitModeMayGenerate(
    manual: boolean,
    writer: FallbackEntry | null,
    context: RoutingContext,
  ): boolean {
    if (context.runtimeV2 === true) return false;
    if (!manual) return true;
    // A picked video model with an image attached is image-to-video (ADR-137), not an
    // image edit: the user's pick stands and chat-service sends it to video generation.
    return writer === null ? false : this.pickedKindOf(writer) === 'CHAT';
  }

  /**
   * What a picked model can produce. Image-output picks were already moved to
   * `IMAGE_*` by resolveManualPick; a video-output model is recognised by the
   * shared predicate chat-service applies (ADR-137).
   */
  private pickedKindOf(pick: FallbackEntry): PickedModelKind {
    if (pick.provider.startsWith('IMAGE_')) return 'IMAGE';
    if (pick.provider === FILE_GENERATION_PROVIDER) return 'FILE';
    return pick.provider.startsWith('VIDEO_') ||
      resolveVideoCapabilityProvider(pick.provider, pick.model) !== undefined
      ? 'VIDEO'
      : 'CHAT';
  }

  /**
   * A generation-only pick (image/video/file model) on a turn the classifier is
   * sure is TEXT — "Hi", a question. Owner decision (ADR-218): answer in text
   * through the AUTO text path and say so (`pickOverridden`) instead of drawing
   * a picture of "Hi". Anything else keeps today's behaviour (the pick stands),
   * and a contradicting TEXT payload is dropped so the published intent always
   * matches what routing did.
   */
  private async textInsteadOfGenerationPick(
    context: RoutingContext,
    pick: FallbackEntry,
  ): Promise<RoutingDecisionResult | null> {
    const answer = await this.resolveTurnIntent(context, this.pickedKindOf(pick));
    const slot = context.turnIntentSlot;
    if (answer?.intent !== 'TEXT' || answer.confidence < TURN_INTENT_PICK_OVERRIDE_MIN_CONFIDENCE) {
      if (answer?.intent === 'TEXT' && slot !== undefined) slot.payload = undefined;
      return null;
    }
    const original = {
      provider: context.forcedProvider ?? pick.provider,
      model: context.forcedModel ?? pick.model,
    };
    this.logger.log(
      `textInsteadOfGenerationPick: ${original.provider}/${original.model} only generates media; TEXT turn (confidence=${String(answer.confidence)}) → AUTO text model`,
    );
    const decision = await this.routeTextTurn({
      ...context,
      userMode: RoutingMode.AUTO,
      forcedProvider: undefined,
      forcedModel: undefined,
    });
    if (slot?.payload !== undefined) slot.payload = { ...slot.payload, pickOverridden: original };
    return decision;
  }

  /** The AUTO text path with no generation gates: cloud router, else best available. */
  private async routeTextTurn(context: RoutingContext): Promise<RoutingDecisionResult> {
    const cloud = await this.tryCloudRouting(context);
    if (cloud) return cloud;
    const state = await this.computeHeuristicState(context);
    return this.withModalityFit(this.applyHeuristicRules(context, state), context);
  }

  /**
   * Image first, then file — the order handleAuto uses. The classifier decides
   * when it answers (ADR-218): a picked chat model with a TEXT turn is never
   * redirected, whatever words the message contains. Local-only modes never
   * consult it: its prompt carries the message, and those modes forbid egress.
   */
  private async detectExplicitModeArtifact(
    context: RoutingContext,
    localOnly: boolean,
  ): Promise<RoutingDecisionResult | null> {
    if (context.attachedAppTurn === true) return null;
    const pickedKind = context.forcedModel === undefined ? undefined : 'CHAT';
    const answer = localOnly ? null : await this.resolveTurnIntent(context, pickedKind);
    if (answer === null) {
      return this.withHeuristicIntent(context, this.explicitArtifactByKeywords(context, localOnly));
    }
    if (answer.intent === 'FILE') {
      return this.buildFileGenerationDecision(context, 'file_intent_model');
    }
    if (answer.intent === 'IMAGE_EDIT' && hasAttachedImageMime(context.attachmentMimeTypes)) {
      return this.buildImageEditDecision(context, localOnly);
    }
    // TEXT, VIDEO, AUDIO_*: the mode's own handler keeps the turn; chat-service
    // handles video and audio.
    return answer.intent === 'IMAGE_GENERATE' || answer.intent === 'IMAGE_EDIT'
      ? this.explicitImageGeneration(context, localOnly)
      : null;
  }

  /** Today's keyword detectors: the fallback when the classifier is unavailable. */
  private explicitArtifactByKeywords(
    context: RoutingContext,
    localOnly: boolean,
  ): RoutingDecisionResult | null {
    const exact = this.exactFileRequest(context);
    if (exact !== null) return exact;
    const intent = this.imageIntentOf(context);
    if (intent === MultimodalImageIntent.EDIT) {
      return this.buildImageEditDecision(context, localOnly);
    }
    return intent === MultimodalImageIntent.GENERATE
      ? this.explicitImageGeneration(context, localOnly)
      : this.fallbackFileRequest(context);
  }

  /** An image generation request outside AUTO. */
  private explicitImageGeneration(
    context: RoutingContext,
    localOnly: boolean,
  ): RoutingDecisionResult | null {
    if (this.pickedToolModelHandlesMedia(context)) {
      this.logger.log(
        `detectExplicitModeArtifact: picked tool-capable model ${context.forcedProvider ?? 'inferred'}/${context.forcedModel ?? ''} keeps the turn; its tool loop generates the image`,
      );
      return null;
    }
    if (context.forcedModel && context.userMode === RoutingMode.MANUAL_MODEL) {
      this.logger.log(
        `detectExplicitModeArtifact: picked chat model ${context.forcedProvider ?? 'inferred'}/${context.forcedModel} cannot generate images → best available image provider`,
      );
    }
    if (!localOnly) return this.buildImageDecisionForBestProvider(context);
    const local = this.buildImageDecision(IMAGE_PROVIDER_LOCAL, IMAGE_MODEL_SD_LOCAL, context);
    return {
      ...local,
      fallbackChain: local.fallbackChain.filter((e) => e.provider === IMAGE_PROVIDER_LOCAL),
    };
  }

  /**
   * The turn's intent from the classifier, asked at most once per request (the
   * slot memoises it). Null = unavailable, and the caller uses the keywords.
   * Runtime V2 agent runs are never classified: a file there is a tool call.
   */
  private async resolveTurnIntent(
    context: RoutingContext,
    pickedModelKind: PickedModelKind | undefined,
  ): Promise<TurnIntentAnswer | null> {
    const slot = context.turnIntentSlot;
    if (slot?.classified === true) return slot.answer ?? null;
    const answer =
      this.turnIntent === undefined || context.runtimeV2 === true
        ? null
        : await this.turnIntent.classify({
            message: context.message,
            userId: context.userId,
            threadId: context.threadId,
            previousTurnKind: context.previousTurnKind,
            attachmentMimeTypes: context.attachmentMimeTypes,
            pickedModelKind,
            fileManifest: context.fileManifest,
          });
    if (slot !== undefined) {
      slot.classified = true;
      slot.answer = answer;
      if (answer !== null) {
        const hasImage = hasAttachedImageMime(context.attachmentMimeTypes);
        slot.payload = modelTurnIntentPayload(answer, hasImage);
      }
    }
    return answer;
  }

  /** Records a keyword-made generation as a HEURISTIC intent; nothing found = no intent. */
  private withHeuristicIntent(
    context: RoutingContext,
    decision: RoutingDecisionResult | null,
  ): RoutingDecisionResult | null {
    if (
      decision !== null &&
      context.turnIntentSlot !== undefined &&
      context.turnIntentSlot.payload === undefined
    ) {
      context.turnIntentSlot.payload = heuristicTurnIntentPayload(decision);
    }
    return decision;
  }

  /**
   * The AUTO generation gate. A classifier answer decides: TEXT, VIDEO and
   * AUDIO skip the keyword image/file gates entirely (chat-service handles
   * video and audio). Only a null answer runs today's keyword detectors.
   */
  private async tryGenerationGate(context: RoutingContext): Promise<RoutingDecisionResult | null> {
    if (context.attachedAppTurn === true) return null;
    const answer = await this.resolveTurnIntent(context, undefined);
    if (answer === null) {
      return this.withHeuristicIntent(context, this.tryImageOrFileGeneration(context));
    }
    if (answer.intent === 'FILE') {
      return this.buildFileGenerationDecision(context, 'file_intent_model');
    }
    if (answer.intent === 'IMAGE_EDIT' && hasAttachedImageMime(context.attachmentMimeTypes)) {
      return this.buildImageEditDecision(context, false);
    }
    if (answer.intent === 'IMAGE_GENERATE' || answer.intent === 'IMAGE_EDIT') {
      return this.buildImageDecisionForBestProvider(context);
    }
    this.logger.log(
      `tryGenerationGate: turn intent ${answer.intent} — keyword image/file gates skipped`,
    );
    return null;
  }

  /**
   * A MANUAL_MODEL pick of a tool-capable chat model keeps the turn for an image
   * request: chat-service's tool loop calls the media tool. Tool support is the shared
   * `modelCanCallMediaTools` (provider has a tool dialect AND a chat model), or the
   * registry flag; the registry column alone was FALSE for grok-4.20-*. AUTO and non-tool
   * models keep the redirect to the best image provider (AUTO keeps it in this
   * batch). Needs the plan to allow media.
   */
  private pickedToolModelHandlesMedia(context: RoutingContext): boolean {
    return (
      context.userMode === RoutingMode.MANUAL_MODEL &&
      context.forcedModel !== undefined &&
      (context.pickedModelSupportsTools === true ||
        modelCanCallMediaTools(
          context.forcedProvider ?? this.inferProvider(context.forcedModel),
          context.forcedModel,
        )) &&
      context.planAllowsMedia !== false
    );
  }

  private get modeHandlers(): ReadonlyMap<RoutingMode, ModeHandler> {
    const handlers = new Map<RoutingMode, ModeHandler>();
    handlers.set(RoutingMode.MANUAL_MODEL, (ctx) => this.handleManualModel(ctx));
    handlers.set(RoutingMode.LOCAL_ONLY, (ctx) => this.handleLocalOnly(ctx));
    handlers.set(RoutingMode.PRIVACY_FIRST, (ctx) => this.handlePrivacyFirst(ctx));
    handlers.set(RoutingMode.LOW_LATENCY, (ctx) => this.handleLowLatency(ctx));
    handlers.set(RoutingMode.HIGH_REASONING, (ctx) => this.handleHighReasoning(ctx));
    handlers.set(RoutingMode.COST_SAVER, (ctx) => this.handleCostSaver(ctx));
    handlers.set(RoutingMode.AUTO, (ctx) => this.handleAuto(ctx));
    return handlers;
  }

  buildFallbackChain(
    primary: FallbackEntry,
    context: RoutingContext,
    sortByCost?: boolean,
  ): FallbackEntry[] {
    this.logger.debug(
      `buildFallbackChain: building for primary=${primary.provider}/${primary.model}`,
    );

    if (primary.provider === FILE_GENERATION_PROVIDER) {
      this.logger.debug('buildFallbackChain: file-generation primary - no cross-class fallback');
      return [];
    }

    if (primary.provider.startsWith('IMAGE_')) {
      const imageChain = this.buildImageFallbackChain(primary, context);
      this.logger.debug(
        `buildFallbackChain: image primary - chain length=${String(imageChain.length)}`,
      );
      return imageChain;
    }

    const isLocalPrimary = primary.provider === LOCAL_PROVIDER;
    const cloudFallbacks: FallbackEntry[] = [];
    const localFallbacks: FallbackEntry[] = [];

    // No ANTHROPIC entry on purpose: the old backup `claude-sonnet-4` is retired
    // (Anthropic answers 404) and was the fallback of most AUTO turns, wasting one
    // attempt each time. A Claude model the user picked or routing chose still runs
    // as the primary; Anthropic is just not a blind backup any more. OpenAI stays.
    const allCloudProviders: FallbackEntry[] = [
      { provider: CLOUD_PROVIDER_OPENAI, model: CLOUD_MODEL_FAST },
      { provider: CLOUD_PROVIDER_GEMINI, model: CLOUD_MODEL_GEMINI_DEFAULT },
      { provider: CLOUD_PROVIDER_GROK, model: CLOUD_MODEL_GROK_DEFAULT },
      // Ollama Cloud was absent here, so a run whose only healthy provider was
      // Ollama ended as "no reachable execution model". A quota-exhausted
      // OpenAI and a credit-depleted Gemini could take the whole request down
      // while nineteen usable Ollama models were reachable.
      { provider: CLOUD_PROVIDER_OLLAMA, model: CLOUD_MODEL_OLLAMA_DEFAULT },
      { provider: CLOUD_PROVIDER_OLLAMA, model: CLOUD_MODEL_OLLAMA_SECONDARY },
    ];

    if (isLocalPrimary) {
      this.logger.debug('buildFallbackChain: primary is local — adding healthy cloud fallbacks');
      // Fallback from local to any healthy cloud connector
      for (const cloud of allCloudProviders) {
        if (this.isConnectorHealthy(cloud.provider, context)) {
          this.logger.debug(
            `buildFallbackChain: adding cloud fallback ${cloud.provider}/${cloud.model}`,
          );
          cloudFallbacks.push(cloud);
        }
      }
    } else {
      // Fallback from cloud: try other cloud connectors first, then local models.
      this.logger.debug('buildFallbackChain: primary is cloud — checking local + other clouds');
      if (this.isRuntimeHealthy('OLLAMA', context)) {
        this.logger.debug('buildFallbackChain: adding local fallback');
        localFallbacks.push({ provider: LOCAL_PROVIDER, model: LOCAL_MODEL_DEFAULT });
      }
      for (const cloud of allCloudProviders) {
        if (
          cloud.provider !== primary.provider &&
          this.isConnectorHealthy(cloud.provider, context)
        ) {
          this.logger.debug(
            `buildFallbackChain: adding cloud fallback ${cloud.provider}/${cloud.model}`,
          );
          cloudFallbacks.push(cloud);
        }
      }
    }

    // Sort by cost (cheapest first) when in cost-saving mode
    if (sortByCost) {
      cloudFallbacks.sort(
        (a, b) => this.estimateProviderCost(a.provider) - this.estimateProviderCost(b.provider),
      );
      this.logger.debug('buildFallbackChain: sorted fallbacks by cost (cheapest first)');
    }

    // Confirmed-healthy providers go ahead of merely-attemptable ones, so the
    // optimistic path costs at most one wasted attempt at the tail of the
    // chain rather than delaying every request.
    cloudFallbacks.sort((a, b) => {
      const confirmed =
        Number(this.isConnectorConfirmedHealthy(b.provider, context)) -
        Number(this.isConnectorConfirmedHealthy(a.provider, context));
      return confirmed !== 0
        ? confirmed
        : this.getLatencyPenalty(a.provider, context) - this.getLatencyPenalty(b.provider, context);
    });

    const chain = [...cloudFallbacks, ...localFallbacks];
    this.logger.debug(`buildFallbackChain: chain built with ${String(chain.length)} entries`);
    return chain;
  }

  private async handleManualModel(context: RoutingContext): Promise<RoutingDecisionResult> {
    // MANUAL_MODEL means "the user chose this exact provider+model". If the
    // caller forgot to populate either, do NOT silently substitute a hardcoded
    // cloud default (`claude-sonnet-4`) — that surfaced as "Connector
    // 'ANTHROPIC' not found" for users without an Anthropic connector
    // configured. Fall through to AUTO so the router actually picks something
    // appropriate for the message + connector availability.
    const primary = this.resolveManualPick(context);
    if (!primary) {
      this.logger.warn(
        `handleManualModel: MANUAL_MODEL with no forcedModel — falling through to AUTO (forcedProvider=${context.forcedProvider ?? 'none'})`,
      );
      return this.handleAuto(context);
    }
    const editPick = this.editCapablePick(primary, context);
    const { provider, model } = editPick;
    this.logger.debug(`handleManualModel: forced provider=${provider} model=${model}`);
    const fallback = this.buildFallbackChain(editPick, context);
    this.logger.debug(`handleManualModel: fallback chain length=${String(fallback.length)}`);

    return {
      selectedProvider: provider,
      selectedModel: model,
      routingMode: RoutingMode.MANUAL_MODEL,
      confidence: 1.0,
      reasonTags: provider.startsWith('IMAGE_')
        ? ['user_forced', 'image_generation']
        : ['user_forced'],
      privacyClass: 'unknown',
      costClass: 'unknown',
      fallbackChain: fallback,
    };
  }

  private async handleLocalOnly(context: RoutingContext): Promise<RoutingDecisionResult> {
    this.logger.debug('handleLocalOnly: selecting local provider only');
    const selectedModel = (await this.selectCategoryModel(context.message)) ?? LOCAL_MODEL_DEFAULT;
    const primary = { provider: LOCAL_PROVIDER, model: selectedModel };
    const fallback = this.buildFallbackChain(primary, context).filter(
      (f) => f.provider === LOCAL_PROVIDER,
    );
    this.logger.debug(
      `handleLocalOnly: model=${selectedModel} fallback chain length=${String(fallback.length)}`,
    );

    return {
      selectedProvider: LOCAL_PROVIDER,
      selectedModel,
      routingMode: RoutingMode.LOCAL_ONLY,
      confidence: 0.8,
      reasonTags: [
        'local_only',
        'privacy_max',
        selectedModel !== LOCAL_MODEL_DEFAULT ? 'category_specific' : 'default_model',
      ],
      privacyClass: 'local',
      costClass: 'free',
      fallbackChain: fallback,
    };
  }

  /** Never a cloud model (owner decision, 2026-11-30): local, or an honest refusal. */
  private async handlePrivacyFirst(context: RoutingContext): Promise<RoutingDecisionResult> {
    const selectedModel = await this.privacyFirstModel(context);
    if (selectedModel === null) {
      this.logger.warn('handlePrivacyFirst: no local model available - refusing');
      return buildPrivacyRefusalDecision();
    }
    this.logger.debug('handlePrivacyFirst: using local provider');
    const primary = { provider: LOCAL_PROVIDER, model: selectedModel };
    return {
      selectedProvider: LOCAL_PROVIDER,
      selectedModel,
      routingMode: RoutingMode.PRIVACY_FIRST,
      confidence: 0.85,
      reasonTags: ['privacy_first', 'local_preferred'],
      privacyClass: 'local',
      costClass: 'free',
      // A privacy-first request must never egress, so no cloud entry may follow: chat-service
      // walks this chain without asking again.
      fallbackChain: this.buildFallbackChain(primary, context).filter(
        (entry) => entry.provider === LOCAL_PROVIDER,
      ),
    };
  }

  private handleLowLatency(context: RoutingContext): Promise<RoutingDecisionResult> {
    return this.decideBySpeed(context, RoutingMode.LOW_LATENCY, {
      reasonTags: ['low_latency', 'fastest_model'],
      costClass: 'low',
      confidence: 0.9,
    });
  }

  private handleHighReasoning(context: RoutingContext): Promise<RoutingDecisionResult> {
    return this.decideBySpeed(context, RoutingMode.HIGH_REASONING, {
      reasonTags: ['high_reasoning', 'strongest_model'],
      costClass: 'high',
      confidence: 0.95,
    });
  }

  /**
   * Fast and Thorough name no model. The candidates are what the plan, exposure and health allow,
   * ordered by catalog price; with none priced the turn is decided as AUTO and keeps its mode.
   */
  private async decideBySpeed(
    context: RoutingContext,
    mode: SpeedMode,
    shape: SpeedDecisionShape,
  ): Promise<RoutingDecisionResult> {
    const ranked = (await this.speedRouter?.rank(context, mode)) ?? [];
    const [primary, ...rest] = ranked;
    if (primary === undefined) {
      const auto = await this.handleAuto(context);
      return {
        ...auto,
        routingMode: mode,
        reasonTags: [...auto.reasonTags, SPEED_MODE_UNPRICED_REASON_TAG],
      };
    }
    return {
      ...shape,
      selectedProvider: primary.provider,
      selectedModel: primary.model,
      routingMode: mode,
      privacyClass: 'cloud',
      fallbackChain: [
        ...rest.slice(0, PLAN_SUBSTITUTE_FALLBACK_LIMIT),
        ...this.buildFallbackChain(primary, context).filter(
          (entry) => entry.provider === LOCAL_PROVIDER,
        ),
      ],
    };
  }

  private handleCostSaver(context: RoutingContext): RoutingDecisionResult {
    const localHealthy = this.isRuntimeHealthy('OLLAMA', context);
    this.logger.debug(`handleCostSaver: localHealthy=${String(localHealthy)}`);

    if (localHealthy) {
      this.logger.debug('handleCostSaver: using free local provider');
      const primary = { provider: LOCAL_PROVIDER, model: LOCAL_MODEL_DEFAULT };
      return {
        selectedProvider: LOCAL_PROVIDER,
        selectedModel: LOCAL_MODEL_DEFAULT,
        routingMode: RoutingMode.COST_SAVER,
        confidence: 0.85,
        reasonTags: ['cost_saver', 'free_local'],
        privacyClass: 'local',
        costClass: 'free',
        fallbackChain: this.buildFallbackChain(primary, context, true),
        estimatedCostPer1M: 0,
      };
    }

    this.logger.debug('handleCostSaver: local unavailable — using cheapest cloud');
    const primary = { provider: CLOUD_PROVIDER_OPENAI, model: CLOUD_MODEL_CHEAP };
    return {
      selectedProvider: CLOUD_PROVIDER_OPENAI,
      selectedModel: CLOUD_MODEL_CHEAP,
      routingMode: RoutingMode.COST_SAVER,
      confidence: 0.8,
      reasonTags: ['cost_saver', 'cheapest_cloud'],
      privacyClass: 'cloud',
      costClass: 'low',
      fallbackChain: this.buildFallbackChain(primary, context, true),
      estimatedCostPer1M: this.estimateProviderCost(CLOUD_PROVIDER_OPENAI),
    };
  }

  private async handleAuto(context: RoutingContext): Promise<RoutingDecisionResult> {
    this.logger.debug('handleAuto: starting AUTO routing');
    const detectedDomain = this.detectLocalEnforcementDomain(context.message);
    // An enforced-local domain can only be honoured by a local runtime that is
    // there. Production runs no ollama-service: a healthcare spec pasted in AUTO
    // was sent to local-ollama and failed with "fetch failed". With no healthy
    // local runtime the turn is routed like any other AUTO turn (cloud
    // router → heuristic best available) instead of to a dead endpoint.
    const localEnforcementDomain =
      detectedDomain !== null && this.isRuntimeHealthy('OLLAMA', context) ? detectedDomain : null;
    if (detectedDomain !== null && localEnforcementDomain === null) {
      this.logger.warn(
        `handleAuto: ${detectedDomain} prefers local but the Ollama runtime is not healthy — routing to an available cloud model`,
      );
    }

    this.logSensitiveContentDetections(context.message);

    if (!localEnforcementDomain) {
      // The user named a model in the prompt ("use nano banana to …"): that
      // model gets the request, before any keyword or router guess.
      const named = await this.tryNamedModel(context);
      if (named) {
        return named;
      }
      const earlyContent = await this.tryGenerationGate(context);
      if (earlyContent) {
        return earlyContent;
      }
      const capabilityResult = this.tryCapabilityRouting(context);
      if (capabilityResult) {
        return this.withModalityFit(capabilityResult, context);
      }
    }

    // Hard privacy filter gates the INVOCATION, not just the answer. The router
    // prompt embeds the user's message, so consulting the router at all is an
    // egress of the very content this domain forbids egressing — harmless while
    // the router is local, third-party disclosure the moment it is not.
    // buildLocalPrivacyDecision is also the only path that filters cloud entries
    // out of the fallback chain, which the emitted AUTO mode does not cause
    // chat-service to do for us.
    if (localEnforcementDomain) {
      this.logger.log(
        `handleAuto: ${localEnforcementDomain} is enforced-local - skipping router invocation`,
      );
      return this.withModalityFit(
        this.buildLocalPrivacyDecision(context, localEnforcementDomain),
        context,
      );
    }

    const cloudResult = await this.tryCloudRouting(context);
    if (cloudResult) {
      return cloudResult;
    }

    // Downgraded enforced domain: the local-first steps below (Ollama router,
    // medical → LOCAL_REASONING category model) would send it straight back to
    // the runtime we just found missing.
    if (detectedDomain !== null) {
      return this.withModalityFit(
        this.applyHeuristicRules(context, await this.computeHeuristicState(context)),
        context,
      );
    }

    const ollamaResult = await this.tryOllamaAssistedRouting(context);
    if (ollamaResult) {
      return this.withModalityFit(ollamaResult, context);
    }

    const categoryResult = await this.detectCategoryRoute(context);
    if (categoryResult) {
      this.logger.log('handleAuto: category-specific local model matched');
      return this.withModalityFit(categoryResult, context);
    }

    this.logger.debug('handleAuto: Ollama router unavailable, using heuristic fallback');
    return this.withModalityFit(await this.handleAutoHeuristic(context), context);
  }

  /**
   * Rule 51 item 13 on every non-cloud-router AUTO path: the cloud router ranks
   * its candidates by modality fit before it picks; the capability (keyword),
   * privacy-local, Ollama router, category and heuristic paths pick first, so their decision is
   * re-ordered afterwards by the same tiers. A text-only pick drops below a
   * capable fallback entry; nothing is removed (chat-service still transforms).
   */
  private withModalityFit(
    decision: RoutingDecisionResult,
    context: RoutingContext,
  ): Promise<RoutingDecisionResult> {
    return (context.requiredModalities ?? []).length === 0
      ? Promise.resolve(decision)
      : this.cloudRouterEligibility.rankDecisionByModalityFit(decision, context);
  }

  private logSensitiveContentDetections(message: string): void {
    const detections: Array<[boolean, string]> = [
      [this.detectPrivacySensitive(message), 'privacy-sensitive content'],
      [this.detectMedicalRequest(message), 'medical content'],
      [this.detectLegalRequest(message), 'legal content'],
      [this.detectFinanceRequest(message), 'financial content'],
      [this.detectExecutiveRequest(message), 'executive content'],
      [this.detectGovernmentRequest(message), 'government/intelligence content'],
    ];
    for (const [matched, label] of detections) {
      if (matched) {
        this.logger.log(`handleAuto: ${label} detected — forcing local routing`);
      }
    }
  }

  /**
   * "Use nano banana to make X", "ask grok …": the catalog resolves the named
   * model (`NamedModelRequestManager`) and the decision is built exactly as a
   * manual pick is — an image-output model goes to its `IMAGE_*` provider
   * (rule 51 item 17), an edit goes to an edit-capable one (item 18). Privacy
   * enforcement ran first; this never overrides it.
   */
  private async tryNamedModel(context: RoutingContext): Promise<RoutingDecisionResult | null> {
    const outcome = await this.namedModelRequest.resolve(context);
    if (outcome === null) return null;
    const named = outcome.resolution;
    if (named === null) {
      if (outcome.notice !== null && context.namedModelSlot !== undefined) {
        context.namedModelSlot.notice = outcome.notice;
      }
      return null;
    }
    const picked = this.resolveManualPick({
      ...context,
      forcedProvider: named.provider,
      forcedModel: named.model,
    });
    if (picked === null) {
      if (context.namedModelSlot !== undefined) {
        context.namedModelSlot.notice = {
          phrase: named.phrase,
          provider: named.provider,
          reason: 'NO_FITTING_MODEL',
        };
      }
      return null;
    }
    const primary = this.editCapablePick(picked, context);
    this.logger.log(
      `handleAuto: user named "${named.phrase}" → ${primary.provider}/${primary.model}`,
    );
    return {
      selectedProvider: primary.provider,
      selectedModel: primary.model,
      routingMode: RoutingMode.AUTO,
      confidence: 0.97,
      reasonTags: [
        'auto',
        'user_named_model',
        `named_model_${named.capability.toLowerCase()}`,
        ...(primary.provider.startsWith('IMAGE_') ? ['image_generation'] : []),
      ],
      privacyClass: 'cloud',
      costClass: 'medium',
      fallbackChain: this.buildFallbackChain(primary, context),
      ...(outcome.prompt === null ? {} : { namedModelPrompt: outcome.prompt }),
    };
  }

  private tryImageOrFileGeneration(context: RoutingContext): RoutingDecisionResult | null {
    const exact = this.exactFileRequest(context);
    if (exact !== null) return exact;
    this.logger.debug('handleAuto: checking for image generation request');
    const imageResult = this.detectImageRequest(context);
    if (imageResult) {
      this.logger.log('handleAuto: image generation request detected — routing to image provider');
      return imageResult;
    }
    this.logger.debug('handleAuto: checking for file generation request');
    const fileResult = this.fallbackFileRequest(context);
    if (fileResult) {
      this.logger.log(
        'handleAuto: file generation request detected — routing to file-gen provider',
      );
      return fileResult;
    }
    return null;
  }

  /** "png" or "smaller" about a file of the chat works on its bytes, before a picture is drawn. */
  private exactFileRequest(context: RoutingContext): RoutingDecisionResult | null {
    const known = context.fileManifest?.items.length ?? 0;
    return known === 0 ? null : this.fallbackFileRequest(context);
  }

  /**
   * The file half of the no-model path. An agent run (Runtime V2) makes files with its tools, so it
   * is never a file job. With the list of the chat's files the strict reading decides alone. Without
   * it (replays, the evaluate endpoint, a list that could not be read) or with the reading switched
   * off, the keyword detector is left with what that reading cannot judge: a long message, or
   * "export the report" with no format.
   */
  private fallbackFileRequest(context: RoutingContext): RoutingDecisionResult | null {
    if (context.runtimeV2 === true) return null;
    const { message, fileManifest, previousTurnKind } = context;
    const reader = this.turnIntent?.readsFiles === true ? this.turnIntent : undefined;
    const manifest = fileManifest ?? { items: [] };
    const file = reader?.fallback({ message, manifest, previousTurnKind }) ?? null;
    const isListed = reader !== undefined && fileManifest !== undefined;
    if (file === null) return isListed ? null : this.detectFileGenerationRequest(context);
    const payload = wordsTurnIntentPayload(file, manifest);
    if (isListed && context.turnIntentSlot !== undefined) context.turnIntentSlot.payload = payload;
    // A stored file is found or sent by chat-service: no generator, and any model may stand by.
    return payload.kind === 'TEXT'
      ? null
      : this.buildFileGenerationDecision(context, 'file_intent_fallback');
  }

  private tryCapabilityRouting(context: RoutingContext): RoutingDecisionResult | null {
    const capabilityResult = this.capabilityRouter.route(context);
    if (!capabilityResult) {
      return null;
    }
    this.logger.log(
      `handleAuto: capability routing → ${capabilityResult.provider}/${capabilityResult.model} (${capabilityResult.capability})`,
    );
    const primary = { provider: capabilityResult.provider, model: capabilityResult.model };
    return {
      selectedProvider: capabilityResult.provider,
      selectedModel: capabilityResult.model,
      routingMode: RoutingMode.AUTO,
      confidence: 0.88,
      reasonTags: ['auto', 'multimodal', capabilityResult.reason],
      privacyClass: 'cloud',
      costClass: 'medium',
      detectedCategory: capabilityResult.capability.toLowerCase(),
      fallbackChain: this.buildFallbackChain(primary, context),
    };
  }

  // Only reached for non-enforced domains: handleAuto returns before this for
  // anything detectLocalEnforcementDomain flags, so the cloud router — like
  // tryOllamaAssistedRouting below it — never sees regulated content.
  //
  // A null return means "use the v1 path", covering three distinct cases:
  // nothing is eligible (skipped before ever calling CloudRouterManager —
  // asking for a trace on a call that could not have run anything would be
  // noise, not evidence), the admin-managed configuration is unpublished or
  // disabled (CloudRouterManager's own rollback switch), or the call threw.
  // A thrown error is caught here rather than left to propagate, because a
  // cloud router failure must never take Auto mode down with it.
  private async tryCloudRouting(context: RoutingContext): Promise<RoutingDecisionResult | null> {
    const eligibleDeployments =
      await this.cloudRouterEligibility.resolveEligibleDeployments(context);
    if (eligibleDeployments.length === 0) {
      this.logger.debug('handleAuto: no cloud-eligible deployments — skipping cloud router');
      return null;
    }

    try {
      const prompt = this.cloudRouterPrompt.buildPrompt(context, eligibleDeployments);
      const result = await this.cloudRouter.route({
        traceId: randomUUID(),
        // The cloud router is the only routing path that spends provider money,
        // so this is what lets that spend reach a wallet instead of stopping at
        // `router_attempts`.
        userId: context.userId,
        prompt,
        eligibleDeploymentIds: eligibleDeployments.map((deployment) => deployment.id),
      });

      if (!result.available) {
        this.logger.debug(
          `handleAuto: cloud router unavailable (${result.reason}) — falling back to v1`,
        );
        return null;
      }
      const { outcome } = result;
      if (!outcome.ok) {
        this.logger.warn(
          `handleAuto: cloud router chain failed (${outcome.code}) — falling back to v1`,
        );
        return null;
      }

      const selected = eligibleDeployments.find(
        (deployment) => deployment.id === outcome.decision.deploymentId,
      );
      if (!selected) {
        // Defensive rather than expected: the coordinator already refuses a
        // decision naming an id outside eligibleDeploymentIds.
        this.logger.warn(
          `handleAuto: cloud router selected an unrecognized deployment ${outcome.decision.deploymentId} — falling back to v1`,
        );
        return null;
      }

      this.logger.log(
        `handleAuto: cloud router selected ${selected.provider}/${selected.providerModelId} (confidence=${String(outcome.decision.confidence)})`,
      );
      return this.buildCloudRoutingDecision(
        selected,
        outcome.decision,
        context,
        routerModelFromAttempts(outcome.attempts),
      );
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'unknown error';
      this.logger.warn(`handleAuto: cloud router threw - ${message} — falling back to v1`);
      return null;
    }
  }

  private buildCloudRoutingDecision(
    selected: EligibleDeploymentRecord,
    decision: RouterDecisionPayload,
    context: RoutingContext,
    routerModel: string | null,
  ): RoutingDecisionResult {
    const isLocal = selected.provider === RouterProvider.OLLAMA;
    const primary = { provider: selected.provider, model: selected.providerModelId };
    return {
      selectedProvider: selected.provider,
      selectedModel: selected.providerModelId,
      routingMode: RoutingMode.AUTO,
      confidence: decision.confidence,
      reasonTags: [
        'auto',
        'cloud_router',
        ...decision.reasonCodes,
        // Multimodal batch 8: how the chosen model fits the attachments.
        ...(selected.modalityFit === undefined ? [] : [modalityFitReasonTag(selected.modalityFit)]),
      ],
      privacyClass: isLocal ? 'local' : 'cloud',
      costClass: isLocal ? 'free' : 'medium',
      fallbackChain: this.buildFallbackChain(primary, context),
      estimatedCostPer1M: isLocal ? 0 : this.estimateProviderCost(selected.provider),
      ...(routerModel === null ? {} : { routerModel }),
    };
  }

  // Only reached for non-enforced domains: handleAuto returns before this for
  // anything detectLocalEnforcementDomain flags, so the router never sees
  // regulated content.
  private async tryOllamaAssistedRouting(
    context: RoutingContext,
  ): Promise<RoutingDecisionResult | null> {
    this.logger.debug('handleAuto: attempting Ollama-assisted routing');
    const ollamaDecision = await this.ollamaRouter.route(context);
    if (!ollamaDecision) {
      return null;
    }
    this.logger.log(
      `handleAuto: Ollama router decided ${ollamaDecision.provider}/${ollamaDecision.model} (confidence=${String(ollamaDecision.confidence)})`,
    );
    if (this.shouldRejectRouterSelection(context, ollamaDecision)) {
      this.logger.warn(
        `handleAuto: rejecting semantically invalid Ollama route ${ollamaDecision.provider}/${ollamaDecision.model} for message="${context.message.slice(0, 80)}"`,
      );
      return null;
    }
    const selectedProvider = ollamaDecision.provider;
    const selectedModel = ollamaDecision.model;
    const primary = { provider: selectedProvider, model: selectedModel };
    return {
      selectedProvider,
      selectedModel,
      routingMode: RoutingMode.AUTO,
      confidence: ollamaDecision.confidence,
      reasonTags: ['auto', 'ollama_router', ollamaDecision.reason],
      privacyClass: selectedProvider === LOCAL_PROVIDER ? 'local' : 'cloud',
      costClass: selectedProvider === LOCAL_PROVIDER ? 'free' : 'medium',
      fallbackChain: this.buildFallbackChain(primary, context),
      routerModel: ollamaDecision.routerModel,
    };
  }

  private detectLocalEnforcementDomain(message: string): string | null {
    if (this.detectPrivacySensitive(message)) {
      return 'domain_privacy';
    }
    if (this.detectMedicalRequest(message)) {
      return 'domain_medical';
    }
    if (this.detectLegalRequest(message)) {
      return 'domain_legal';
    }
    if (this.detectFinanceRequest(message)) {
      return 'domain_finance';
    }
    if (this.detectExecutiveRequest(message)) {
      return 'domain_executive';
    }
    return this.detectGovernmentRequest(message) ? 'domain_government' : null;
  }

  private async handleAutoHeuristic(context: RoutingContext): Promise<RoutingDecisionResult> {
    this.logger.debug('handleAutoHeuristic: starting heuristic-based routing');

    const earlyContent = await this.tryGenerationGate(context);
    if (earlyContent) {
      return earlyContent;
    }
    const capabilityResult = this.tryCapabilityRouting(context);
    if (capabilityResult) {
      return capabilityResult;
    }
    const categoryResult = await this.detectCategoryRoute(context);
    if (categoryResult) {
      this.logger.debug('handleAutoHeuristic: category-specific local model matched');
      return categoryResult;
    }

    const heuristicState = await this.computeHeuristicState(context);
    return this.applyHeuristicRules(context, heuristicState);
  }

  private async computeHeuristicState(context: RoutingContext): Promise<HeuristicState> {
    const localHealthy = this.isRuntimeHealthy('OLLAMA', context);
    const messageLength = context.message.length;
    const complexity = context.complexity;
    const canPreferGenericLocal = await this.canPreferGenericLocal(context);
    const localLatencyMs = recordGet(context.providerLatencyMs, LOCAL_PROVIDER) ?? null;
    this.logger.debug(
      `handleAutoHeuristic: localHealthy=${String(localHealthy)} messageLength=${String(messageLength)} complexity=${complexity?.class ?? 'unclassified'} canPreferGenericLocal=${String(canPreferGenericLocal)} localLatencyMs=${String(localLatencyMs ?? 'n/a')}`,
    );
    const cloudPriority: FallbackEntry[] = [
      { provider: CLOUD_PROVIDER_ANTHROPIC, model: CLOUD_MODEL_DEFAULT },
      { provider: CLOUD_PROVIDER_OPENAI, model: CLOUD_MODEL_FAST },
      { provider: CLOUD_PROVIDER_GEMINI, model: CLOUD_MODEL_GEMINI_DEFAULT },
    ];
    const bestAvailable = this.selectBestCloudCandidate(context, cloudPriority);
    const localLikelySlow =
      localLatencyMs !== null &&
      localLatencyMs >= (context.localDegradeLatencyMs ?? 18_000) &&
      bestAvailable !== null;
    return {
      localHealthy,
      messageLength,
      complexity,
      canPreferGenericLocal,
      cloudPriority,
      bestAvailable,
      localLikelySlow,
    };
  }

  private applyHeuristicRules(
    context: RoutingContext,
    state: HeuristicState,
  ): RoutingDecisionResult {
    const expertResult = this.tryExpertComplexityRoute(context, state);
    if (expertResult) {
      return expertResult;
    }
    const localResult = this.tryLocalPreferredRoute(context, state);
    if (localResult) {
      return localResult;
    }
    const includedResult = this.tryIncludedCloudRoute(context, state);
    if (includedResult) {
      return includedResult;
    }
    const cloudResult = this.tryCloudRoute(context, state);
    return cloudResult ?? this.buildNoReachableModelDecision();
  }

  /**
   * Cost-aware AUTO: an easy turn goes to the included Ollama Cloud model, which
   * spends no credit, and only COMPLEX/EXPERT work (or a missing, unconfirmed or
   * circuit-open Ollama Cloud) reaches a credit model. Needs a CONFIRMED healthy
   * connector so an unknown state never swaps a working paid route for a guess.
   */
  private tryIncludedCloudRoute(
    context: RoutingContext,
    state: HeuristicState,
  ): RoutingDecisionResult | null {
    const complexity = state.complexity?.class;
    const isHard = complexity === ComplexityClass.COMPLEX || complexity === ComplexityClass.EXPERT;
    if (
      isHard ||
      !this.isConnectorConfirmedHealthy(CLOUD_PROVIDER_OLLAMA, context) ||
      this.isProviderCircuitOpen(CLOUD_PROVIDER_OLLAMA, context)
    ) {
      return null;
    }
    this.logger.log('handleAutoHeuristic: easy turn — routing to the included Ollama Cloud model');
    const primary = { provider: CLOUD_PROVIDER_OLLAMA, model: CLOUD_MODEL_OLLAMA_DEFAULT };
    return {
      selectedProvider: primary.provider,
      selectedModel: primary.model,
      routingMode: RoutingMode.AUTO,
      confidence: 0.72,
      reasonTags: ['auto', 'cost_efficient', 'included_model_preferred'],
      privacyClass: 'cloud',
      costClass: 'free',
      fallbackChain: this.buildFallbackChain(primary, context),
      estimatedCostPer1M: 0,
    };
  }

  private tryExpertComplexityRoute(
    context: RoutingContext,
    state: HeuristicState,
  ): RoutingDecisionResult | null {
    if (
      state.complexity?.class !== ComplexityClass.EXPERT ||
      !this.isConnectorHealthy(CLOUD_PROVIDER_ANTHROPIC, context)
    ) {
      return null;
    }
    this.logger.log('handleAutoHeuristic: EXPERT complexity — routing to high-reasoning cloud');
    const primary = { provider: CLOUD_PROVIDER_ANTHROPIC, model: CLOUD_MODEL_REASONING };
    return {
      selectedProvider: CLOUD_PROVIDER_ANTHROPIC,
      selectedModel: CLOUD_MODEL_REASONING,
      routingMode: RoutingMode.AUTO,
      confidence: 0.82,
      reasonTags: ['auto', 'expert_complexity', 'high_reasoning_cloud'],
      privacyClass: 'cloud',
      costClass: 'high',
      fallbackChain: this.buildFallbackChain(primary, context),
      estimatedCostPer1M: this.estimateProviderCost(CLOUD_PROVIDER_ANTHROPIC),
    };
  }

  private tryLocalPreferredRoute(
    context: RoutingContext,
    state: HeuristicState,
  ): RoutingDecisionResult | null {
    if (!state.localHealthy || !state.canPreferGenericLocal || state.localLikelySlow) {
      return null;
    }
    const isSimple = state.complexity?.class === ComplexityClass.SIMPLE;
    const isShort = state.messageLength < 500;
    if (!isSimple && !isShort) {
      return null;
    }
    if (isSimple) {
      this.logger.log('handleAutoHeuristic: SIMPLE complexity + local available — routing local');
    } else {
      this.logger.debug('handleAutoHeuristic: short message + local available — using local');
    }
    const primary = { provider: LOCAL_PROVIDER, model: LOCAL_MODEL_DEFAULT };
    const reasonTags = isSimple
      ? ['auto', 'simple_complexity', 'local_preferred']
      : ['auto', 'short_message', 'local_available'];
    return {
      selectedProvider: LOCAL_PROVIDER,
      selectedModel: LOCAL_MODEL_DEFAULT,
      routingMode: RoutingMode.AUTO,
      confidence: CONFIDENCE_HEURISTIC_FALLBACK,
      reasonTags,
      privacyClass: 'local',
      costClass: 'free',
      fallbackChain: this.buildFallbackChain(primary, context),
      estimatedCostPer1M: 0,
    };
  }

  private tryCloudRoute(
    context: RoutingContext,
    state: HeuristicState,
  ): RoutingDecisionResult | null {
    if (state.bestAvailable) {
      this.logger.debug(
        `handleAutoHeuristic: best available cloud=${state.bestAvailable.provider}/${state.bestAvailable.model}`,
      );
      return {
        selectedProvider: state.bestAvailable.provider,
        selectedModel: state.bestAvailable.model,
        routingMode: RoutingMode.AUTO,
        confidence: state.localLikelySlow ? 0.8 : 0.75,
        reasonTags: [
          'auto',
          'cloud_preferred',
          'connector_available',
          ...(state.localLikelySlow ? ['latency_aware', 'local_slow'] : ['latency_aware']),
        ],
        privacyClass: 'cloud',
        costClass: 'medium',
        fallbackChain: this.buildFallbackChain(state.bestAvailable, context),
      };
    }
    return null;
  }

  private buildNoReachableModelDecision(): RoutingDecisionResult {
    this.logger.warn('handleAutoHeuristic: no reachable execution model');
    return {
      selectedProvider: 'UNAVAILABLE',
      selectedModel: 'NONE',
      routingMode: RoutingMode.AUTO,
      confidence: 0,
      reasonTags: ['auto', 'no_reachable_execution_model'],
      privacyClass: 'unknown',
      costClass: 'unknown',
      fallbackChain: [],
    };
  }

  private inferProvider(model: string): string {
    this.logger.debug(`inferProvider: inferring provider for model="${model}"`);
    const lower = model.toLowerCase().replace(MODEL_RESOURCE_PREFIX_PATTERN, '');
    // Image-output models first, by the predicate chat-service shares — the
    // chat rules below would claim `grok-imagine-image` for GROK chat and
    // `gemini-2.5-flash-image` for GEMINI chat.
    const imageProvider = inferImageCapabilityProvider(lower);
    if (imageProvider !== undefined) return imageProvider;

    for (const rule of PROVIDER_INFERENCE_RULES) {
      if (this.matchesProviderRule(lower, rule)) {
        return rule.provider;
      }
    }
    return CLOUD_PROVIDER_ANTHROPIC;
  }

  private matchesProviderRule(lower: string, rule: ProviderInferenceRule): boolean {
    return rule.startsWith?.some((p) => lower.startsWith(p))
      ? true
      : (rule.includes?.some((p) => lower.includes(p)) ?? false);
  }

  private detectImageRequest(context: RoutingContext): RoutingDecisionResult | null {
    const intent = this.imageIntentOf(context);
    if (intent === MultimodalImageIntent.EDIT) {
      this.logger.log('detectImageRequest: image EDIT of the attached image');
      return this.buildImageEditDecision(context, false);
    }
    if (intent !== MultimodalImageIntent.GENERATE) {
      return null;
    }
    this.logger.log('detectImageRequest: image generation request detected via keyword heuristic');
    return this.buildImageDecisionForBestProvider(context);
  }

  /**
   * GENERATE / EDIT / ANALYZE / NONE for this turn (`@claw/shared-utilities`
   * `classifyImageIntent`). An edit needs an attached image (rule 51 item 18);
   * without one the answer is the generation detector's, as before. With one,
   * an ANALYZE question never becomes an image job.
   */
  private imageIntentOf(context: RoutingContext): MultimodalImageIntent {
    if (!hasAttachedImageMime(context.attachmentMimeTypes)) {
      return this.imageDetection.detect(context.message).matched
        ? MultimodalImageIntent.GENERATE
        : MultimodalImageIntent.NONE;
    }
    return classifyImageIntent(context.message, true);
  }

  /**
   * An EDIT of the attached image: the first HEALTHY provider that really uses
   * a reference (capability table, not provider-name ifs). None healthy → the
   * first edit provider anyway, so image-service answers the honest
   * IMAGE_EDIT_UNAVAILABLE rather than a chat model pretending to edit.
   */
  private buildImageEditDecision(
    context: RoutingContext,
    localOnly: boolean,
  ): RoutingDecisionResult {
    const editors = imageEditProviders().filter(
      (entry) => !localOnly || entry.provider === IMAGE_PROVIDER_LOCAL,
    );
    const healthy = editors.find((entry) => this.isImageProviderHealthy(entry.provider, context));
    const chosen = healthy ?? editors[0];
    const provider = chosen?.provider ?? IMAGE_PROVIDER_LOCAL;
    const model = chosen?.editModel ?? IMAGE_MODEL_SD_LOCAL;
    this.logger.log(
      `buildImageEditDecision: edit → ${provider}/${model} healthy=${String(healthy !== undefined)}`,
    );
    const decision = this.buildImageDecision(provider, model, context);
    return {
      ...decision,
      reasonTags: ['auto', 'image_edit', 'reference_image'],
      privacyClass: localOnly ? 'local' : decision.privacyClass,
      fallbackChain: decision.fallbackChain.filter(
        (entry) =>
          supportsImageEdit(entry.provider) &&
          (!localOnly || entry.provider === IMAGE_PROVIDER_LOCAL),
      ),
    };
  }

  /**
   * A picked image model keeps its provider for an edit when that provider can
   * edit (rule 51 item 17); dall-e-3 moves to the provider's edit model. A
   * picked provider that cannot use a reference (Grok, ComfyUI) would silently
   * draw an unrelated picture, so the edit goes to a provider that can.
   */
  private editCapablePick(primary: FallbackEntry, context: RoutingContext): FallbackEntry {
    if (!primary.provider.startsWith('IMAGE_')) return primary;
    if (this.imageIntentOf(context) !== MultimodalImageIntent.EDIT) return primary;
    const model = imageEditModelFor(primary.provider, primary.model);
    if (model !== undefined) return { provider: primary.provider, model };
    const edit = this.buildImageEditDecision(context, false);
    this.logger.log(
      `editCapablePick: ${primary.provider}/${primary.model} cannot edit an image → ${edit.selectedProvider}/${edit.selectedModel}`,
    );
    return { provider: edit.selectedProvider, model: edit.selectedModel };
  }

  private buildImageDecisionForBestProvider(context: RoutingContext): RoutingDecisionResult {
    if (this.isConnectorHealthy('GEMINI', context)) {
      return this.buildImageDecision(IMAGE_PROVIDER_GEMINI, IMAGE_MODEL_IMAGEN, context);
    }
    return this.isConnectorHealthy('OPENAI', context)
      ? this.buildImageDecision(IMAGE_PROVIDER_OPENAI, IMAGE_MODEL_OPENAI, context)
      : this.buildImageDecision(IMAGE_PROVIDER_LOCAL, IMAGE_MODEL_SD_LOCAL, context);
  }

  private buildImageDecision(
    provider: string,
    model: string,
    context: RoutingContext,
  ): RoutingDecisionResult {
    const primary = { provider, model };
    return {
      selectedProvider: provider,
      selectedModel: model,
      routingMode: RoutingMode.AUTO,
      confidence: 0.95,
      reasonTags: ['auto', 'image_generation', 'keyword_detected'],
      privacyClass: provider === IMAGE_PROVIDER_LOCAL ? 'local' : 'cloud',
      costClass: provider === IMAGE_PROVIDER_LOCAL ? 'free' : 'medium',
      fallbackChain: this.buildFallbackChain(primary, context),
    };
  }

  private detectFileGenerationRequest(context: RoutingContext): RoutingDecisionResult | null {
    this.logger.debug('detectFileGenerationRequest: scanning message for file-gen keywords');
    const intent = detectFileIntent(context.message);
    this.logger.debug(
      `detectFileGenerationRequest: file=${String(intent.isFileRequest)} reason=${intent.reason}`,
    );
    if (!intent.isFileRequest) {
      return null;
    }

    this.logger.log(
      'detectFileGenerationRequest: file generation request detected via keyword heuristic',
    );
    return this.buildFileGenerationDecision(context, `file_intent_${intent.reason}`);
  }

  /** A file-generation decision; `reasonTag` names who decided (a keyword reason or the model). */
  private buildFileGenerationDecision(
    context: RoutingContext,
    reasonTag: string,
  ): RoutingDecisionResult {
    const primary = { provider: FILE_GENERATION_PROVIDER, model: 'auto' };
    return {
      selectedProvider: FILE_GENERATION_PROVIDER,
      selectedModel: 'auto',
      routingMode: RoutingMode.AUTO,
      confidence: 0.95,
      reasonTags: ['auto', 'file_generation', reasonTag],
      privacyClass: 'cloud',
      costClass: 'medium',
      fallbackChain: this.buildFallbackChain(primary, context),
    };
  }

  detectCodingRequest(message: string): boolean {
    return matchKeyword(message, CODING_KEYWORDS);
  }

  detectReasoningRequest(message: string): boolean {
    return matchKeyword(message, REASONING_KEYWORDS);
  }

  detectThinkingRequest(message: string): boolean {
    return matchKeyword(message, THINKING_KEYWORDS);
  }

  detectInfrastructureRequest(message: string): boolean {
    return matchKeyword(message, INFRASTRUCTURE_KEYWORDS);
  }

  detectDataAnalysisRequest(message: string): boolean {
    return matchKeyword(message, DATA_ANALYSIS_KEYWORDS);
  }

  detectBusinessRequest(message: string): boolean {
    return matchKeyword(message, BUSINESS_KEYWORDS);
  }

  detectCreativeWritingRequest(message: string): boolean {
    return matchKeyword(message, CREATIVE_WRITING_KEYWORDS);
  }

  detectSecurityRequest(message: string): boolean {
    return matchKeyword(message, SECURITY_KEYWORDS);
  }

  detectMedicalRequest(message: string): boolean {
    return matchKeyword(message, MEDICAL_KEYWORDS);
  }

  detectLegalRequest(message: string): boolean {
    return matchKeyword(message, LEGAL_KEYWORDS);
  }

  detectTranslationRequest(message: string): boolean {
    return matchKeyword(message, TRANSLATION_KEYWORDS);
  }

  detectHRRequest(message: string): boolean {
    return matchKeyword(message, HR_KEYWORDS);
  }

  detectFinanceRequest(message: string): boolean {
    return matchKeyword(message, FINANCE_KEYWORDS);
  }

  detectOperationsRequest(message: string): boolean {
    return matchKeyword(message, OPERATIONS_KEYWORDS);
  }

  detectSalesRequest(message: string): boolean {
    return matchKeyword(message, SALES_KEYWORDS);
  }

  detectRealEstateRequest(message: string): boolean {
    return matchKeyword(message, REAL_ESTATE_KEYWORDS);
  }

  detectEducationRequest(message: string): boolean {
    return matchKeyword(message, EDUCATION_KEYWORDS);
  }

  detectCustomerSupportRequest(message: string): boolean {
    return matchKeyword(message, CUSTOMER_SUPPORT_KEYWORDS);
  }

  detectVideoAudioRequest(message: string): boolean {
    return matchKeyword(message, VIDEO_AUDIO_KEYWORDS);
  }

  detectDesignRequest(message: string): boolean {
    return matchKeyword(message, DESIGN_KEYWORDS);
  }

  detectResearchRequest(message: string): boolean {
    return matchKeyword(message, RESEARCH_KEYWORDS);
  }

  detectExecutiveRequest(message: string): boolean {
    return matchKeyword(message, EXECUTIVE_KEYWORDS);
  }

  detectEngineeringRequest(message: string): boolean {
    return matchKeyword(message, ENGINEERING_KEYWORDS);
  }

  detectScienceRequest(message: string): boolean {
    return matchKeyword(message, SCIENCE_KEYWORDS);
  }

  detectGovernmentRequest(message: string): boolean {
    return matchKeyword(message, GOVERNMENT_KEYWORDS);
  }

  detectLogisticsRequest(message: string): boolean {
    return matchKeyword(message, LOGISTICS_KEYWORDS);
  }

  detectHospitalityRequest(message: string): boolean {
    return matchKeyword(message, HOSPITALITY_KEYWORDS);
  }

  detectMediaRequest(message: string): boolean {
    return matchKeyword(message, MEDIA_KEYWORDS);
  }

  detectSustainabilityRequest(message: string): boolean {
    return matchKeyword(message, SUSTAINABILITY_KEYWORDS);
  }

  detectPrivacySensitive(message: string): boolean {
    return matchKeyword(message, PRIVACY_KEYWORDS);
  }

  private buildExplanation(
    result: RoutingDecisionResult,
    complexity: ComplexityClassification,
  ): RoutingExplanation {
    const factors: ExplanationFactor[] = [
      {
        factor: 'routing_mode',
        value: result.routingMode,
        weight: 'HIGH',
        description: `Routing mode: ${result.routingMode}`,
      },
      {
        factor: 'complexity',
        value: complexity.class,
        weight: 'HIGH',
        description: `Message complexity: ${complexity.class} (${complexity.wordCount} words${complexity.factors.length > 0 ? `, factors: ${complexity.factors.join(', ')}` : ''})`,
      },
      {
        factor: 'privacy',
        value: result.privacyClass,
        weight: 'HIGH',
        description:
          result.privacyClass === 'local'
            ? 'Privacy-sensitive content — routed locally'
            : 'No privacy constraints detected',
      },
      {
        factor: 'cost',
        value: result.costClass,
        weight: 'MEDIUM',
        description: `Cost class: ${result.costClass}${result.estimatedCostPer1M !== undefined ? ` (~$${result.estimatedCostPer1M.toFixed(2)}/1M tokens)` : ''}`,
      },
    ];

    if (result.detectedCategory) {
      factors.push({
        factor: 'category',
        value: result.detectedCategory,
        weight: 'MEDIUM',
        description: `Detected task category: ${result.detectedCategory}`,
      });
    }

    if (result.latencySlaMs !== undefined) {
      factors.push({
        factor: 'latency_sla',
        value: `${String(result.latencySlaMs)}ms`,
        weight: 'LOW',
        description: `Target latency SLA: ${String(result.latencySlaMs)}ms`,
      });
    }

    return {
      summary: `Routed to ${result.selectedProvider}/${result.selectedModel} via ${result.routingMode} mode`,
      factors,
      rejected: [],
    };
  }

  private buildLocalPrivacyDecision(
    context: RoutingContext,
    detectedDomain?: string,
  ): RoutingDecisionResult {
    const primary = { provider: LOCAL_PROVIDER, model: LOCAL_MODEL_DEFAULT };
    const reasonTags = ['auto', 'privacy_enforced', 'local_only'];
    if (detectedDomain) {
      reasonTags.push(detectedDomain);
    }
    this.logger.log(
      `buildLocalPrivacyDecision: routing to local (domain=${detectedDomain ?? 'generic'})`,
    );

    const category = detectedDomain?.replace('domain_', '') ?? 'general';
    const latencySlaMs =
      recordGet(CATEGORY_LATENCY_SLA_MS, category) ?? recordGet(CATEGORY_LATENCY_SLA_MS, 'general');

    return {
      selectedProvider: LOCAL_PROVIDER,
      selectedModel: LOCAL_MODEL_DEFAULT,
      routingMode: RoutingMode.AUTO,
      confidence: CONFIDENCE_PRIVACY_ENFORCED,
      reasonTags,
      privacyClass: 'local',
      costClass: 'free',
      fallbackChain: this.buildFallbackChain(primary, context).filter(
        (f) => f.provider === LOCAL_PROVIDER,
      ),
      detectedCategory: category,
      estimatedCostPer1M: 0,
      latencySlaMs,
    };
  }

  private async detectCategoryRoute(
    context: RoutingContext,
  ): Promise<RoutingDecisionResult | null> {
    // NOTE: previously this method early-returned when isRuntimeHealthy('OLLAMA')
    // was false. That gate is too strict: an Ollama-assisted *router* model
    // timeout flags the whole runtime unhealthy, even though the actual
    // coding / reasoning / etc. chat models on the same Ollama are fine.
    // The result was that the category-aware routing (coding → LOCAL_CODING,
    // medical → LOCAL_REASONING, etc.) was bypassed and we fell through to a
    // hardcoded cloud "best-effort" pick (ANTHROPIC/claude-sonnet-4) that
    // doesn't exist on installs without an Anthropic connector. We now still
    // attempt category routing; if the chosen role has no installed model
    // (findModelForRole returns null) the existing fall-through logic kicks
    // in and the heuristic path runs as before — preserving the cloud
    // best-effort path for installs that genuinely have no local models.
    const ollamaRuntimeHealthy = this.isRuntimeHealthy('OLLAMA', context);
    if (!ollamaRuntimeHealthy) {
      this.logger.warn(
        'detectCategoryRoute: Ollama runtime flagged unhealthy — still attempting category routing (chat models may be reachable even if router model timed out)',
      );
    }

    const multiIntent = this.resolveMultipleCategories(context.message);
    if (multiIntent.primary === 'general') {
      return null;
    }

    const role = this.mapCategoryToRole(multiIntent.primary);
    if (!role) {
      return null;
    }

    const latencySlaMs =
      CATEGORY_LATENCY_SLA_MS[multiIntent.primary] ?? CATEGORY_LATENCY_SLA_MS['general'];
    const reasonTags = this.buildCategoryReasonTags(multiIntent, role);

    const cloudCategoryDecision = this.buildCloudCategoryDecision(
      role,
      context,
      multiIntent,
      reasonTags,
    );
    if (cloudCategoryDecision !== null) {
      return cloudCategoryDecision;
    }

    const estimatedCostPer1M = this.estimateProviderCost(LOCAL_PROVIDER);

    const model = await this.findModelForRole(role);
    if (model) {
      this.logger.log(`detectCategoryRoute: role=${role} model=${model.name}:${model.tag}`);
      const decision = this.buildCategoryDecision(model, role, context);
      return {
        ...decision,
        reasonTags,
        detectedCategory: multiIntent.primary,
        secondaryCategory: multiIntent.secondary ?? undefined,
        matchCount: multiIntent.matchCount,
        estimatedCostPer1M,
        latencySlaMs,
      };
    }

    // No specialized model installed for this role — use default local model
    this.logger.log(`detectCategoryRoute: no model for role=${role}, using default local`);
    const primary = { provider: LOCAL_PROVIDER, model: LOCAL_MODEL_DEFAULT };
    return {
      selectedProvider: LOCAL_PROVIDER,
      selectedModel: LOCAL_MODEL_DEFAULT,
      routingMode: RoutingMode.AUTO,
      confidence: multiIntent.confidence,
      reasonTags,
      privacyClass: 'local',
      costClass: 'free',
      fallbackChain: this.buildFallbackChain(primary, context),
      detectedCategory: multiIntent.primary,
      secondaryCategory: multiIntent.secondary ?? undefined,
      matchCount: multiIntent.matchCount,
      estimatedCostPer1M,
      latencySlaMs,
    };
  }

  private buildCategoryReasonTags(multiIntent: MultiIntentResult, role: LocalModelRole): string[] {
    const tags = ['auto', 'category_detected', `role_${role.toLowerCase()}`];
    tags.push(`category_${multiIntent.primary}`);
    if (multiIntent.secondary) {
      tags.push(`secondary_${multiIntent.secondary}`);
    }
    if (multiIntent.matchCount > 1) {
      tags.push('multi_intent');
    }
    return tags;
  }

  private detectCategoryRole(message: string): LocalModelRole | null {
    const multiIntent = this.resolveMultipleCategories(message);

    return multiIntent.primary === 'general' ? null : this.mapCategoryToRole(multiIntent.primary);
  }

  private mapCategoryToRole(category: string): LocalModelRole | null {
    const roleMap: Record<string, LocalModelRole> = {
      security: LocalModelRole.LOCAL_CODING,
      coding: LocalModelRole.LOCAL_CODING,
      infrastructure: LocalModelRole.LOCAL_CODING,
      medical: LocalModelRole.LOCAL_REASONING,
      legal: LocalModelRole.LOCAL_REASONING,
      finance: LocalModelRole.LOCAL_REASONING,
      real_estate: LocalModelRole.LOCAL_REASONING,
      executive: LocalModelRole.LOCAL_REASONING,
      engineering: LocalModelRole.LOCAL_REASONING,
      science: LocalModelRole.LOCAL_REASONING,
      government: LocalModelRole.LOCAL_REASONING,
      data_analysis: LocalModelRole.LOCAL_REASONING,
      research: LocalModelRole.LOCAL_REASONING,
      reasoning: LocalModelRole.LOCAL_REASONING,
      thinking: LocalModelRole.LOCAL_THINKING,
      operations: LocalModelRole.LOCAL_FILE_GENERATION,
      business: LocalModelRole.LOCAL_FILE_GENERATION,
      hr: LocalModelRole.LOCAL_FALLBACK_CHAT,
      sales: LocalModelRole.LOCAL_FALLBACK_CHAT,
      translation: LocalModelRole.LOCAL_FALLBACK_CHAT,
      education: LocalModelRole.LOCAL_FALLBACK_CHAT,
      customer_support: LocalModelRole.LOCAL_FALLBACK_CHAT,
      video_audio: LocalModelRole.LOCAL_FALLBACK_CHAT,
      design: LocalModelRole.LOCAL_FALLBACK_CHAT,
      logistics: LocalModelRole.LOCAL_FALLBACK_CHAT,
      hospitality: LocalModelRole.LOCAL_FALLBACK_CHAT,
      media: LocalModelRole.LOCAL_FALLBACK_CHAT,
      sustainability: LocalModelRole.LOCAL_FALLBACK_CHAT,
      creative_writing: LocalModelRole.LOCAL_FALLBACK_CHAT,
    };

    return recordGet(roleMap, category) ?? null;
  }

  private async findModelForRole(role: LocalModelRole): Promise<InstalledModelInfo | null> {
    const models = await this.promptBuilder.fetchInstalledModels();
    return models.find((m) => m.roles.includes(role)) ?? null;
  }

  private async canPreferGenericLocal(context: RoutingContext): Promise<boolean> {
    if (!this.isRuntimeHealthy('OLLAMA', context)) {
      return false;
    }

    const models = await this.promptBuilder.getInstalledModels();
    const usable = models.filter((model) => !model.roles.includes('ROUTER'));
    return usable.some((model) => this.isGenericChatModel(model));
  }

  private isGenericChatModel(model: InstalledModelInfo): boolean {
    if (model.roles.includes(LocalModelRole.LOCAL_FALLBACK_CHAT)) {
      return true;
    }

    const category = (model.category ?? '').toUpperCase();
    return category === 'GENERAL';
  }

  private buildCategoryDecision(
    model: InstalledModelInfo,
    role: LocalModelRole,
    context: RoutingContext,
  ): RoutingDecisionResult {
    const modelName = `${model.name}:${model.tag}`;
    const primary = { provider: LOCAL_PROVIDER, model: modelName };
    return {
      selectedProvider: LOCAL_PROVIDER,
      selectedModel: modelName,
      routingMode: RoutingMode.AUTO,
      confidence: CONFIDENCE_CATEGORY_KEYWORD,
      reasonTags: ['auto', 'category_specific', `role_${role.toLowerCase()}`],
      privacyClass: 'local',
      costClass: 'free',
      fallbackChain: this.buildFallbackChain(primary, context),
    };
  }

  private buildCloudCategoryDecision(
    role: LocalModelRole,
    context: RoutingContext,
    multiIntent: MultiIntentResult,
    reasonTags: string[],
  ): RoutingDecisionResult | null {
    const category = multiIntent.primary;
    const latencySlaMs =
      recordGet(CATEGORY_LATENCY_SLA_MS, category) ?? recordGet(CATEGORY_LATENCY_SLA_MS, 'general');
    const hasCodingSignal = this.detectCodingRequest(context.message);
    const hasReasoningSignal =
      this.detectReasoningRequest(context.message) || this.detectThinkingRequest(context.message);

    const build = (
      provider: string,
      model: string,
      costClass: RoutingDecisionResult['costClass'],
      confidence: number,
      extraReasonTag: string,
    ): RoutingDecisionResult => {
      const primary = { provider, model };
      return {
        selectedProvider: provider,
        selectedModel: model,
        routingMode: RoutingMode.AUTO,
        confidence,
        reasonTags: [...reasonTags, extraReasonTag],
        privacyClass: 'cloud',
        costClass,
        fallbackChain: this.buildFallbackChain(primary, context),
        detectedCategory: category,
        secondaryCategory: multiIntent.secondary ?? undefined,
        matchCount: multiIntent.matchCount,
        estimatedCostPer1M: this.estimateProviderCost(provider),
        latencySlaMs,
      };
    };

    if (role === LocalModelRole.LOCAL_CODING && hasCodingSignal) {
      if (this.isConnectorHealthy(CLOUD_PROVIDER_ANTHROPIC, context)) {
        return build(
          CLOUD_PROVIDER_ANTHROPIC,
          CLOUD_MODEL_DEFAULT,
          'high',
          0.93,
          'cloud_coding_preferred',
        );
      }
      if (this.isConnectorHealthy(CLOUD_PROVIDER_OPENAI, context)) {
        return build(
          CLOUD_PROVIDER_OPENAI,
          CLOUD_MODEL_FAST,
          'medium',
          0.86,
          'cloud_coding_fallback',
        );
      }
    }

    if (role === LocalModelRole.LOCAL_REASONING && hasReasoningSignal) {
      if (this.isConnectorHealthy(CLOUD_PROVIDER_ANTHROPIC, context)) {
        return build(
          CLOUD_PROVIDER_ANTHROPIC,
          CLOUD_MODEL_REASONING,
          'high',
          0.94,
          'cloud_reasoning_preferred',
        );
      }
      if (this.isConnectorHealthy(CLOUD_PROVIDER_GEMINI, context)) {
        return build(
          CLOUD_PROVIDER_GEMINI,
          CLOUD_MODEL_GEMINI_DEFAULT,
          'medium',
          0.88,
          'cloud_reasoning_fallback',
        );
      }
    }

    return null;
  }

  private async selectCategoryModel(message: string): Promise<string | null> {
    const role = this.detectCategoryRole(message);
    if (!role) {
      return null;
    }
    const model = await this.findModelForRole(role);
    return !model ? null : `${model.name}:${model.tag}`;
  }

  private buildImageFallbackChain(
    primary: FallbackEntry,
    context: RoutingContext,
  ): FallbackEntry[] {
    const candidates: FallbackEntry[] = [
      { provider: IMAGE_PROVIDER_GEMINI, model: IMAGE_MODEL_IMAGEN },
      { provider: IMAGE_PROVIDER_OPENAI, model: IMAGE_MODEL_OPENAI },
      { provider: IMAGE_PROVIDER_LOCAL, model: IMAGE_MODEL_SD_LOCAL },
    ];

    const fallback = candidates
      .filter((candidate) => candidate.provider !== primary.provider)
      .filter((candidate) => this.isImageProviderHealthy(candidate.provider, context));

    fallback.sort(
      (a, b) =>
        this.getLatencyPenalty(a.provider, context) - this.getLatencyPenalty(b.provider, context),
    );

    return fallback;
  }

  private isImageProviderHealthy(provider: string, context: RoutingContext): boolean {
    switch (provider) {
      case IMAGE_PROVIDER_GEMINI:
        return this.isConnectorHealthy(CLOUD_PROVIDER_GEMINI, context);
      case IMAGE_PROVIDER_OPENAI:
        return this.isConnectorHealthy(CLOUD_PROVIDER_OPENAI, context);
      case IMAGE_PROVIDER_LOCAL:
        return this.isRuntimeHealthy('OLLAMA', context);
      default:
        return false;
    }
  }

  private selectBestCloudCandidate(
    context: RoutingContext,
    cloudPriority: FallbackEntry[],
  ): FallbackEntry | null {
    const healthyCandidates = cloudPriority.filter(
      (candidate) =>
        this.isConnectorHealthy(candidate.provider, context) &&
        !this.isProviderCircuitOpen(candidate.provider, context),
    );

    if (healthyCandidates.length === 0) {
      return null;
    }

    // Prefer a provider we KNOW is healthy for the primary route.
    //
    // Making unknown providers attemptable fixed the outage, but applied here
    // it also promoted them ahead of a confirmed one: on a Gemini-only install
    // the primary became the unconfigured ANTHROPIC on every request, so each
    // message burned a guaranteed-failing first attempt and recorded the wrong
    // provider in RoutingDecision. Unknown providers stay available — they are
    // simply the fallback, which is what "attemptable" was meant to mean.
    const confirmed = healthyCandidates.filter((candidate) =>
      this.isConnectorConfirmedHealthy(candidate.provider, context),
    );
    const preferred = confirmed.length > 0 ? confirmed : healthyCandidates;

    preferred.sort(
      (a, b) =>
        this.getLatencyPenalty(a.provider, context) - this.getLatencyPenalty(b.provider, context),
    );

    return preferred[0] ?? null;
  }

  private getLatencyPenalty(provider: string, context: RoutingContext): number {
    if (this.isProviderCircuitOpen(provider, context)) {
      return Number.MAX_SAFE_INTEGER;
    }

    const candidates = this.getProviderMetricCandidates(provider);
    const latencyMap = context.providerLatencyMs ?? {};
    const latencyPenaltyStepMs = context.latencyPenaltyStepMs ?? 6_000;
    let bestLatency = Number.POSITIVE_INFINITY;

    for (const candidate of candidates) {
      const value = recordGet(latencyMap, candidate);
      if (typeof value === 'number' && value > 0 && value < bestLatency) {
        bestLatency = value;
      }
    }

    return !Number.isFinite(bestLatency) ? 0 : Math.floor(bestLatency / latencyPenaltyStepMs);
  }

  private isProviderCircuitOpen(provider: string, context: RoutingContext): boolean {
    const circuitMap = context.providerCircuitOpenUntil;
    if (!circuitMap) {
      return false;
    }

    const now = Date.now();
    const candidates = this.getProviderMetricCandidates(provider);
    return candidates.some((candidate) => {
      const openUntil = recordGet(circuitMap, candidate);
      return typeof openUntil === 'number' && openUntil > now;
    });
  }

  private getProviderMetricCandidates(provider: string): string[] {
    if (provider === LOCAL_PROVIDER || provider === IMAGE_PROVIDER_LOCAL) {
      return [provider, LOCAL_PROVIDER];
    }
    if (provider === IMAGE_PROVIDER_OPENAI) {
      return [provider, CLOUD_PROVIDER_OPENAI];
    }
    if (provider === IMAGE_PROVIDER_GROK) {
      return [provider, CLOUD_PROVIDER_GROK];
    }
    return provider === IMAGE_PROVIDER_GEMINI ? [provider, CLOUD_PROVIDER_GEMINI] : [provider];
  }

  private isRuntimeHealthy(runtime: string, context: RoutingContext): boolean {
    if (runtime === 'OLLAMA' && this.isProviderCircuitOpen(LOCAL_PROVIDER, context)) {
      this.logger.debug(
        `isRuntimeHealthy: runtime=${runtime} healthy=false (latency circuit open)`,
      );
      return false;
    }

    // Missing health is not evidence that a runtime can execute a request.
    const healthy = recordGet(context.runtimeHealth, runtime) ?? false;
    this.logger.debug(`isRuntimeHealthy: runtime=${runtime} healthy=${String(healthy)}`);
    return healthy;
  }

  /**
   * Whether a provider may be attempted.
   *
   * This used to fail CLOSED: an empty health map, or simply a provider the map
   * had never heard of, meant "unavailable". The map is hydrated once at boot
   * from the connector service, so a single slow start left it empty for the
   * lifetime of the process and every request answered
   * `NO_REACHABLE_EXECUTION_MODEL` while three healthy connectors sat there
   * unused. Users saw "UNAVAILABLE / NONE" with a working OpenAI, Gemini and
   * Ollama Cloud configured.
   *
   * Absence of evidence is not evidence of absence, so an unknown provider is
   * now attemptable. Only a provider explicitly recorded as unhealthy, or one
   * whose latency circuit is open, is excluded — and execution still verifies
   * by actually calling it, falling through the chain when it fails. Known-good
   * providers are ordered ahead of unknown ones by the caller, so this costs a
   * wasted attempt at worst and prevents a total outage at best.
   */
  private isConnectorHealthy(provider: string, context: RoutingContext): boolean {
    if (this.isProviderCircuitOpen(provider, context)) {
      this.logger.debug(
        `isConnectorHealthy: provider=${provider} unhealthy (latency circuit open)`,
      );
      return false;
    }

    const healthMap = context.connectorHealth;
    const recorded = healthMap ? recordGet(healthMap, provider) : undefined;
    if (recorded === undefined) {
      this.logger.debug(
        `isConnectorHealthy: provider=${provider} has no health record — attemptable`,
      );
      return true;
    }

    this.logger.debug(`isConnectorHealthy: provider=${provider} healthy=${String(recorded)}`);
    return recorded;
  }

  /** True only when the provider is recorded healthy, used for ordering. */
  private isConnectorConfirmedHealthy(provider: string, context: RoutingContext): boolean {
    const healthMap = context.connectorHealth;
    return healthMap ? recordGet(healthMap, provider) === true : false;
  }

  resolveMultipleCategories(message: string): MultiIntentResult {
    const matches = this.collectCategoryMatches(message);

    if (matches.length === 0) {
      return { primary: 'general', secondary: null, confidence: 0.5, matchCount: 0 };
    }
    if (matches.length === 1) {
      const singleMatch = matches[0] as { category: string; priority: number };
      return {
        primary: singleMatch.category,
        secondary: null,
        confidence: MULTI_INTENT_CONFIDENCE_SINGLE,
        matchCount: 1,
      };
    }

    // Sort by priority (lower = higher priority, privacy-sensitive wins)
    matches.sort((a, b) => a.priority - b.priority);
    const confidence =
      matches.length > 2 ? MULTI_INTENT_CONFIDENCE_MULTI : MULTI_INTENT_CONFIDENCE_DOUBLE;
    const topMatch = matches[0] as { category: string; priority: number };

    return {
      primary: topMatch.category,
      secondary: matches[1]?.category ?? null,
      confidence,
      matchCount: matches.length,
    };
  }

  estimateProviderCost(provider: string): number {
    const costs = recordGet(PROVIDER_COST_PER_1M_TOKENS, provider);
    return !costs ? 0 : (costs.input + costs.output) / 2;
  }

  private collectCategoryMatches(message: string): Array<{ category: string; priority: number }> {
    const matches: Array<{ category: string; priority: number }> = [];
    const detectors: Array<{ category: string; detect: (msg: string) => boolean }> = [
      { category: 'medical', detect: (m) => this.detectMedicalRequest(m) },
      { category: 'legal', detect: (m) => this.detectLegalRequest(m) },
      { category: 'finance', detect: (m) => this.detectFinanceRequest(m) },
      { category: 'government', detect: (m) => this.detectGovernmentRequest(m) },
      { category: 'executive', detect: (m) => this.detectExecutiveRequest(m) },
      { category: 'security', detect: (m) => this.detectSecurityRequest(m) },
      { category: 'engineering', detect: (m) => this.detectEngineeringRequest(m) },
      { category: 'science', detect: (m) => this.detectScienceRequest(m) },
      { category: 'coding', detect: (m) => this.detectCodingRequest(m) },
      { category: 'infrastructure', detect: (m) => this.detectInfrastructureRequest(m) },
      { category: 'data_analysis', detect: (m) => this.detectDataAnalysisRequest(m) },
      { category: 'reasoning', detect: (m) => this.detectReasoningRequest(m) },
      { category: 'thinking', detect: (m) => this.detectThinkingRequest(m) },
      { category: 'creative_writing', detect: (m) => this.detectCreativeWritingRequest(m) },
      { category: 'business', detect: (m) => this.detectBusinessRequest(m) },
      { category: 'operations', detect: (m) => this.detectOperationsRequest(m) },
      { category: 'hr', detect: (m) => this.detectHRRequest(m) },
      { category: 'sales', detect: (m) => this.detectSalesRequest(m) },
      { category: 'education', detect: (m) => this.detectEducationRequest(m) },
      { category: 'customer_support', detect: (m) => this.detectCustomerSupportRequest(m) },
      { category: 'design', detect: (m) => this.detectDesignRequest(m) },
      { category: 'media', detect: (m) => this.detectMediaRequest(m) },
      { category: 'hospitality', detect: (m) => this.detectHospitalityRequest(m) },
      { category: 'logistics', detect: (m) => this.detectLogisticsRequest(m) },
      { category: 'sustainability', detect: (m) => this.detectSustainabilityRequest(m) },
      { category: 'translation', detect: (m) => this.detectTranslationRequest(m) },
      { category: 'real_estate', detect: (m) => this.detectRealEstateRequest(m) },
      { category: 'video_audio', detect: (m) => this.detectVideoAudioRequest(m) },
      { category: 'research', detect: (m) => this.detectResearchRequest(m) },
    ];

    for (const detector of detectors) {
      if (detector.detect(message)) {
        const priority = MULTI_INTENT_PRIORITY[detector.category] ?? 6;
        matches.push({ category: detector.category, priority });
      }
    }

    return matches;
  }

  async getActivePolicies(): Promise<RoutingPolicy[]> {
    return this.policiesRepository.findActivePolicies();
  }

  /**
   * Evaluate active policies and return a mode override if any policy applies.
   * Policies are evaluated by priority (highest first). The first matching
   * policy's routingMode is used as the override.
   */
  private applyPolicies(policies: RoutingPolicy[], _context: RoutingContext): RoutingMode | null {
    if (policies.length === 0) {
      return null;
    }

    // Sort by priority descending (highest priority wins)
    const sorted = [...policies].sort((a, b) => b.priority - a.priority);
    const topPolicy = sorted[0];

    if (!topPolicy) {
      return null;
    }

    this.logger.log(
      `Applying routing policy "${topPolicy.name}" (priority=${String(topPolicy.priority)}, mode=${topPolicy.routingMode})`,
    );

    return topPolicy.routingMode;
  }

  private shouldRejectRouterSelection(
    context: RoutingContext,
    decision: RouterDecisionSnapshot,
  ): boolean {
    const { message } = context;
    // The router model must not hand an app's work to a generator either.
    if (
      context.attachedAppTurn === true &&
      (decision.provider.startsWith('IMAGE_') || decision.provider === FILE_GENERATION_PROVIDER)
    ) {
      return true;
    }
    if (decision.provider === FILE_GENERATION_PROVIDER) {
      return (
        context.runtimeV2 === true ||
        this.detectFileGenerationRequest({ message } as RoutingContext) === null
      );
    }

    if (decision.provider.startsWith('IMAGE_')) {
      return (
        this.detectImageRequest({
          message,
          attachmentMimeTypes: context.attachmentMimeTypes,
          connectorHealth: { GEMINI: true, OPENAI: true },
          runtimeHealth: { OLLAMA: true },
        } as RoutingContext) === null
      );
    }

    if (
      decision.provider === LOCAL_PROVIDER &&
      decision.model === LOCAL_MODEL_DEFAULT &&
      decision.reason.startsWith('Router selected unavailable ')
    ) {
      const match = decision.reason.match(
        /^Router selected unavailable ([^;]+); using local AUTO$/,
      );
      const originalProvider = match?.[1];
      if (originalProvider?.startsWith('IMAGE_')) {
        return (
          this.detectImageRequest({
            message,
            attachmentMimeTypes: context.attachmentMimeTypes,
            connectorHealth: { GEMINI: true, OPENAI: true },
            runtimeHealth: { OLLAMA: true },
          } as RoutingContext) === null
        );
      }

      if (originalProvider === FILE_GENERATION_PROVIDER) {
        return this.detectFileGenerationRequest({ message } as RoutingContext) === null;
      }
    }

    return false;
  }
}
