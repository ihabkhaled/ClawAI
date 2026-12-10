import { latestUserTurnText } from '../utilities/quoted-turn.utility';
import { HttpStatus, Injectable, Logger, type OnModuleInit, Optional } from '@nestjs/common';
import { AsyncLocalStorage } from 'node:async_hooks';
import {
  BillingErrorCode,
  LocalModelRole,
  type PaygFinalizeOutcome,
  PaygSurface,
  type ResolvedEffort,
  type ResolvedSpeed,
  TokenLedgerContext,
  type TokenUsage,
  TokenUsageSource,
} from '@claw/shared-types';
import type { PaygFinalizeUsage, PaygHold, PaygReleaseReason } from '@claw/shared-entitlements';
import { randomUUID } from 'node:crypto';
import {
  declaredHost,
  extractAnthropicUsage,
  extractGeminiUsage,
  extractOllamaUsage,
  extractOpenAiCompatibleUsage,
  knownContextWindow,
  SPEED_PATH_ANTHROPIC_SPEED,
  SPEED_PATH_OPENAI_SERVICE_TIER,
  unreportedOutputTokens,
  withObservedSpeed,
} from '@claw/shared-utilities';
import { AppConfig } from '../../../app/config/app.config';
import type { HttpResponse } from '../../../common/types';
import {
  buildInterServiceAuthHeader,
  httpRequest,
  httpStream,
  recordGet,
} from '../../../common/utilities';
import { withCallerAbort } from '../../../common/utilities/abort-signal.utility';
import { trimTrailingSlashes } from '../../../common/utilities/trim-trailing-slashes.utility';
import {
  BusinessException,
  GenerationConcurrencyExceededException,
  PickedModelFailedException,
  ProviderCreditExhaustedException,
  ProviderModelUnavailableException,
  RuntimeRunStoppedException,
} from '../../../common/errors';
import { GenerationConcurrencyService } from '../services/generation-concurrency.service';
import { ModelExposureClient } from '../clients/model-exposure.client';
import { ModelAuthorizationDenialReason } from '../enums/model-authorization-denial-reason.enum';
import { ModelAuthorizationMetricsService } from '../services/model-authorization-metrics.service';
import {
  ANTHROPIC_PROVIDER,
  FILE_GENERATION_PROVIDER,
  GEMINI_OPENAI_COMPATIBILITY_SUFFIX,
  GEMINI_PROVIDER,
  IMAGE_PROVIDER_PREFIX,
  LLAMACPP_CONNECTOR_PROVIDER,
  LLAMACPP_PROVIDER,
  LOCAL_ONLY_ROUTING_MODES,
  OLLAMA_CONNECTOR_PROVIDER,
  OLLAMA_PROVIDER,
  PROVIDER_BASE_URLS,
  VIDEO_PROVIDER_PREFIX,
} from '../../../common/constants';
import {
  type AnthropicMessagesRequest,
  type CloudProviderRequestBody,
  type ConnectorConfigResponse,
  type FileGenerateResponse,
  type GeminiNativeChatRequest,
  type ImageGenerateRequest,
  type ImageGenerateResponse,
  type LlmResponse,
  type MessageRoutedData,
  type OllamaChatMessage,
  type OllamaChatRequest,
  type OllamaChatResponse,
  type OllamaGenerateRequest,
  type OllamaGenerateResponse,
  type OpenAiChatMessage,
  type OpenAiChatRequest,
  type OpenAiChatResponse,
  type ResolvedProviderConfig,
  type ThreadSettings,
  type ToolLoopOutcome,
} from '../types/execution.types';
import type { UnbilledThinkingSpend } from '../types/unbilled-thinking.types';
import {
  buildInternalGenerateOllamaMessages,
  buildInternalGenerateOpenAiMessages,
  withEstimatedImageTokens,
} from '../utilities/internal-generate-images.utility';
import type {
  CandidateChainState,
  CandidateOutcome,
  ExecutionMetadata,
  PreparedExecution,
  RunCandidateArgs,
} from '../types/execution-outcome.types';
import { newCandidateChainState } from '../utilities/candidate-chain.utility';
import type { AttemptRecord } from '../types/fallback-executor.types';
import type { NormalizedToolCall, TranslatedToolCatalog } from '../types/provider-tool.types';
import {
  resolveToolChoicePayload,
  resolveToolDialect,
} from '../utilities/provider-tool-dialect.utility';
import {
  buildObservedSpeed,
  effortFlagForRequest,
  effortLevelForRequest,
  isEffortDowngraded,
  isSpeedUnavailable,
  resolveExecutionEffort,
  resolveExecutionSpeed,
  speedTierForRequest,
} from '../utilities/provider-effort.utility';
import {
  buildAnthropicToolTurnMessages,
  buildOllamaToolTurnMessages,
  buildOpenAiToolTurnMessages,
  normalizeToolCalls,
  toAnthropicToolSpecs,
  toOpenAiToolSpecs,
  translateToolCatalog,
} from '../utilities/provider-tool-translation.utility';
import { isSearchToolName, requestedToolsOf } from '../utilities/pending-search.utility';
import type { RequestedTool } from '../types/search-continuation.types';
import {
  ANTHROPIC_TOOL_DEFAULT_MAX_TOKENS,
  OPENAI_TOOL_CALLS_FINISH_REASON,
} from '../constants/provider-tool.constants';
import { ANTHROPIC_PAUSED_FINISH_REASON } from '../constants/anthropic-native-transport.constants';
import {
  CACHED_JSON_BYTES_PER_TOKEN,
  CACHED_TOOL_PROMPT_MARGIN_TOKENS,
} from '../constants/anthropic-prompt-cache.constants';
import type { JudgeRefereeConfig, JudgeRefereeResult } from '../types/judge-referee.types';
import type {
  InternalGenerateArgs,
  InternalGenerateReply,
  InternalGenerateResponse,
  InternalGenerateSettleResponse,
  InternalGenerateStreamOptions,
  InternalGenerateUsageOwner,
  PreparedInternalGenerate,
} from '../types/internal-generate.types';
import type { InternalGenerateSettleDto } from '../dto/internal-generate-settle.dto';
import { InternalGenerateSettlement } from '../enums/internal-generate-settlement.enum';
import { InternalGenerateSettlementVerdict } from '../enums/internal-generate-settlement-verdict.enum';
import {
  internalGenerateMaxTokensWithRoom,
  internalGenerateThinking,
  internalGenerateWithinAnswerBudget,
} from '../utilities/internal-generate-thinking.utility';
import type { FoldedProviderStream } from '../types/internal-generate-stream.types';
import {
  INTERNAL_GENERATE_BUFFERED_MAX_MS,
  INTERNAL_GENERATE_CODE_SETTLEMENT_UNCONFIRMED,
  INTERNAL_GENERATE_IDLE_TIMEOUT_MS,
  INTERNAL_GENERATE_IMAGE_PROMPT_TOKENS,
  INTERNAL_GENERATE_MAX_TOTAL_MS,
  INTERNAL_GENERATE_PLAN_GATED_SURFACES,
  INTERNAL_GENERATE_QUOTA_ONLY_SURFACES,
} from '../constants/internal-generate.constants';
import { classifyGenerateFailure } from '../utilities/internal-generate-failure.utility';
import {
  assertAnswered,
  assertOllamaReplyAnswered,
  foldProviderStream,
  parseJsonObject,
  resolveFoldedAnswer,
} from '../utilities/internal-generate-stream.utility';
import { type AssembledContext } from '../types/context.types';
import { ContextAssemblyManager } from './context-assembly.manager';
import { AttachmentDeliveryManager } from './attachment-delivery.manager';
import { deliveryEntriesOf, nativeImageContents } from '../utilities/attachment-delivery.utility';
import type { FileDeliveryEntry } from '../types/file-delivery.types';
import { QualityCheckManager } from './quality-check.manager';
import { JudgeRefereeManager } from './judge-referee.manager';
import { SearchFirstManager } from './search-first.manager';
import { mapWithConcurrency } from '../utilities/bounded-parallel.utility';
import { RESEARCH_TOOL_CALL_PARALLEL_LIMIT } from '../constants/research-gateway.constants';
import { WORKFLOW_KIND_SEARCH_FIRST } from '../constants/search-first.constants';
import type { SearchFirstOutcome } from '../types/search-first.types';
import { ChatStreamService } from '../services/chat-stream.service';
import { StreamCancellationService } from '../services/stream-cancellation.service';
import { isUserStopSignal } from '../utilities/user-stop.utility';
import { isOllamaTransport, openCallStop, openStreamStop } from '../utilities/ollama-stop.utility';
import { audioUsageOf } from '../utilities/audio-usage.utility';
import { stoppedReplayResponse } from '../utilities/stopped-replay.utility';
import {
  stoppedToolLoopResult,
  stoppedToolLoopTurn,
} from '../utilities/stopped-tool-loop-turn.utility';
import type {
  CancelledCallSource,
  HeldDispatchRequest,
  HeldDispatchResult,
  OllamaStop,
  SimulatedOllamaTarget,
  ToolLoopTurnResult,
} from '../types/ollama-stop.types';
import { ProviderStreamExecutor } from './provider-stream-executor.manager';
import {
  AiStreamProtocol,
  OllamaToolPhase,
  ProgressActorType,
  ProviderToolDialect,
  StreamEventType,
  ToolChoiceMode,
} from '../../../common/enums';
import { modelRejectsSamplingParams } from '../utilities/anthropic-sampling.utility';
import { SAMPLING_PARAMETER_TEMPERATURE } from '../constants/sampling-parameter.constants';
import {
  modelRejectsCustomTemperature,
  modelRequiresMaxCompletionTokens,
  openAiEffortField,
} from '../utilities/openai-request-shape.utility';
import {
  OPENAI_RESPONSES_MAX_TOOLS,
  OPENAI_RESPONSES_PATH,
} from '../constants/openai-responses.constants';
import {
  isOpenAiResponsesModel,
  needsOpenAiResponsesApi,
} from '../utilities/openai-responses-route.utility';
import { toOpenAiResponsesRequest } from '../utilities/openai-responses-request.utility';
import { readOpenAiResponsesReply } from '../utilities/openai-responses-reasoning.utility';
import { openAiStreamTarget } from '../utilities/openai-responses-stream-target.utility';
import { type OpenAiResponsesRequest } from '../types/openai-responses-request.types';
import { type StreamEventTranslator } from '../types/provider-stream.types';
import { estimateTokensFromText } from '../utilities/token-estimator.utility';
import { estimateCancelledStreamUsage } from '../utilities/cancelled-stream-usage.utility';
import { splitOllamaMessageReasoning } from '../utilities/buffered-reasoning.utility';
import { boundImageGenerationPrompt } from '../utilities/image-generation-prompt.utility';
import { buildReferenceImagePrompt } from '../utilities/image-reference-prompt.utility';
import { transformOpenAiMessagesToOllama } from '../utilities/ollama-message-shape.utility';
import { transformOpenAiMessagesToAnthropic } from '../utilities/anthropic-message-shape.utility';
import { appendTailToConversation } from '../utilities/anthropic-turn-tail.utility';
import { applyAnthropicPromptCache } from '../utilities/anthropic-prompt-cache.utility';
import { PromptCachePolicyService } from '../services/prompt-cache-policy.service';
import type { AnthropicMessagesResponse } from '../types/anthropic-message-shape.types';
import {
  buildAnthropicMessagesUrl,
  buildAnthropicNativeHeaders,
  readAnthropicMessageContent,
} from '../utilities/anthropic-messages-response.utility';
import { withConnectorGatewayHeaders } from '../utilities/connector-gateway-headers.utility';
import { geminiGenerateContentUrl } from '../utilities/gemini-model-url.utility';
import { buildGeminiRequestBody } from '../utilities/gemini-request-builder.utility';
import {
  hasNativeAudioDelivery,
  nativeAudioTokenEstimate,
  nativeMediaTokenEstimate,
} from '../utilities/native-audio.utility';
import {
  hasVideoAttachment,
  resolveVideoAttachmentCandidates,
} from '../utilities/video-attachment-routing.utility';
import type { GeminiFileUploadFn, GeminiGenerateContentResponse } from '../types/gemini.types';
import { GeminiFilesApiManager } from './gemini-files-api.manager';
import type {
  StreamContext,
  StreamExecutionInput,
  StreamExecutionResult,
} from '../types/stream-execution.types';
import type { VisibleProgressStatus } from '../types/stream.types';
import { LocalModelSelectionService } from '../services/local-model-selection.service';
import { AccessControlService } from '../services/access-control.service';
import {
  DEFAULT_MAX_OUTPUT_TOKENS,
  FAST_PATH_COMPLEXITY_PATTERN,
  FAST_PATH_CONTEXT_MAX_CITATIONS,
  FAST_PATH_MAX_NEWLINES,
  FAST_PATH_MAX_OUTPUT_TOKENS,
  FAST_PATH_MAX_PROMPT_CHARS,
  FAST_PATH_MAX_PROMPT_WORDS,
  FAST_PATH_MIN_RESPONSE_CHARS,
  FAST_PATH_OPERATIONAL_PREFIX_PATTERN,
  FAST_PATH_RESPONSE_CONSTRAINT,
  FAST_PATH_TARGET_LATENCY_MS,
  HARD_MAX_OUTPUT_TOKENS,
  MIN_OUTPUT_TOKENS,
  STANDARD_TARGET_LATENCY_MS,
} from '../constants/execution-fast-path.constants';
import {
  computeDefaultMaxTokensForProvider,
  computeWindowFitMaxTokens,
} from '../constants/output-token-bounds.constants';
import type { ExecutionOptions } from '../types/execution-options.types';
import { OLLAMA_TOOL_LOOP_WRAPUP_INSTRUCTION } from '../constants/agentic-loop.constants';
import {
  executeOllamaCloudToolCall,
  executeResearchWebFetch,
  executeResearchWebSearch,
  truncateResult,
} from '../utilities/ollama-cloud-tool-runner.utility';
import {
  describeProviderErrorResponse,
  extractSafeProviderErrorMessage,
  isProviderErrorResponse,
} from '../utilities/provider-error-response.utility';
import {
  TOOL_GET_CRAWLED_PAGE,
  TOOL_WEB_FETCH,
  TOOL_WEB_SEARCH,
} from '../constants/ollama-cloud-tools.constants';
import {
  buildGetCrawledPageToolDefinition,
  executeGetCrawledPage,
  numberCrawlPages,
} from '../utilities/crawl-retrieval-tool.utility';
import { admitToolLoopWebCall } from '../utilities/tool-loop-web-gate.utility';
import { MODEL_TOOL_WEB_OFF_MESSAGE } from '../constants/model-research.constants';
import type { ToolLoopWebBudget, ToolLoopWebGate } from '../types/model-research.types';
import {
  assertProvenFetchAddress,
  buildResearchAddressIndex,
  toolLoopProvenance,
} from '../utilities/research-url-provenance.utility';
import type { ResearchAddressIndex } from '../types/research-url-provenance.types';
import type { CrawlRetrievalContext } from '../types/crawl-retrieval.types';
import type {
  OllamaCloudToolCall,
  OllamaToolTranscript,
  OllamaToolTranscriptTurn,
  ToolLoopHoldLedger,
} from '../types/ollama-cloud-tool.types';
import { delay, providerFailureCode } from '../utilities/runtime-v2-provider-failure.utility';
import {
  carriesUrl,
  isAccountExhaustion,
  providerRetryPlan,
  redactProviderText,
  sanitizeUserFacingErrorMessage,
  toProviderHttpFailure,
} from '../utilities/provider-http-failure.utility';
import type { ProviderRetryPlan } from '../types/provider-retry.types';
import { ModelOutputLimitClient } from '../clients/model-output-limit.client';
import { ModelUnavailableClient } from '../clients/model-unavailable.client';
import { ProviderCircuitBreakerManager } from './provider-circuit-breaker.manager';
import { MediaToolLoopManager } from './media-tool-loop.manager';
import { ChatContextGatewayManager } from './chat-context-gateway.manager';
import {
  carriesMediaLink,
  searchedVideosContext,
  urlsOfEvidenceBlock,
} from '../utilities/media-link.utility';
import { PluginToolLoopManager } from './plugin-tool-loop.manager';
import { isAbortedSignal, mediaGenerationsField } from '../utilities/media-metadata.utility';
import { releaseReasonFor, withCallDeadline } from '../utilities/call-deadline.utility';
import { wantsMediaTools } from '../utilities/media-tool-eligibility.utility';
import { hasPluginRefs } from '../utilities/plugin-refs.utility';
import { paygForPluginRound } from '../utilities/plugin-payg-round.utility';
import { SamplingParameterSupportManager } from './sampling-parameter-support.manager';
import {
  describePickedModelFailure,
  isPickedModelTurn,
  isProviderWideFailure,
  isSubstitutableFailure,
  pickedCandidateSkipReason,
  pickedModelCandidateChain,
  pickedModelFallbackPart,
  suggestedModelsAfterFailure,
} from '../utilities/picked-model-fallback.utility';
import {
  creditFallbackPart,
  creditFallbackReason,
  creditFallbackStops,
  noteCreditRefusal,
  refusalSparesCheaperModels,
  skipsAfterCreditStop,
  skipsMeteredAfterRefusal,
} from '../utilities/credit-fallback.utility';
import {
  PROVIDER_CREDIT_MIN_OUTPUT_TOKENS,
  PROVIDER_REQUEST_FAILED_MESSAGE,
} from '../constants/provider-credit.constants';
import {
  isPaygDelegatedProvider,
  isPaygExemptProvider,
  isRuntimeAgentCall,
  normalizePaygProvider,
  paygSurfaceForTokenContext,
  paygUnmeteredHold,
  paygWorkflowForTokenContext,
  retryPaygCall,
  settledHoldIds,
  withOutputCeiling,
} from '../utilities/payg-metering.utility';
import { paygDisclosableCost } from '../utilities/payg-cost-disclosure.utility';
import {
  PAYG_CLAMPED_NOTICE_DESCRIPTION,
  PAYG_CLAMPED_NOTICE_LABEL,
  PAYG_CLAMPED_STAGE_ID,
  PAYG_CREDIT_ERROR_MESSAGES,
  PAYG_CREDIT_FALLBACK_ERROR_MESSAGE,
  PAYG_WORKFLOW_COMPARE_LANE,
  PAYG_WORKFLOW_FILE_CONTENT,
  PAYG_WORKFLOW_INTERNAL_GENERATE,
  PAYG_WORKFLOW_TOOL_LOOP,
  PAYG_WORKFLOW_TOOL_LOOP_WRAPUP,
  PAYG_WORKFLOW_VISION_HELPER,
  PAYG_WORKFLOW_VISION_PROMPT,
} from '../constants/payg.constants';
import type { HelperExecution, VisionHelperInvoker } from '../types/vision-helper.types';
import { VisionHelperManager } from './vision-helper.manager';
import { VideoDeliveryManager } from './video-delivery.manager';
import { VISION_PROMPT_MODEL } from '../constants/vision-prompt.constants';
import { FileWriterCandidatesClient } from '../clients/file-writer-candidates.client';
import { ProviderCreditHeadroomClient } from '../clients/provider-credit-headroom.client';
import type { FileContentCandidate, FileContentCandidateOptions } from '../types/file-writer.types';
import {
  detectRequestedFileFormat,
  fileLimitResponse,
  fileWriterMemories,
  fileWriterSystemPrompt,
  unwrapWholeCodeFence,
} from '../utilities/file-format.utility';
import {
  fileWriterOptionsFor,
  stripWriterReasoning,
  toFileContentCandidates,
} from '../utilities/file-writer.utility';
import {
  imageMaskRefusalResponse,
  readImageMaskRefusalCode,
  readMaskFileId,
} from '../utilities/image-mask-refusal.utility';
import type { ChokepointCall, ChokepointUsage, PaygCallOptions } from '../types/payg.types';
import { LabModelRole } from '../../../common/enums/lab-model-role.enum';
import { LAB_HELPER_SURFACES } from '../constants/lab-run.constants';
import type { LabCallAdmission } from '../types/lab-run.types';
import { isLabCall } from '../utilities/lab-run.utility';
import {
  IMAGE_GENERATION_PLAN_FEATURE,
  PLAN_ROUTING_REFUSED_MESSAGE,
} from '../constants/plan-feature-refusal.constants';
import {
  imagePlanRefusalResponse,
  isPlanFeatureDisabledResponse,
} from '../utilities/plan-feature-refusal.utility';
import { assertNotPrivacyRefused } from '../utilities/privacy-first-refusal.utility';
import { isGenerationProvider } from '../utilities/generation-provider.utility';
import {
  assertLocalOnlyAllows,
  currentLocalOnlyTurn,
  isLocalOnlyMode,
} from '../utilities/local-only-turn.utility';
import { VideoGenerationManager } from './video-generation.manager';
import type { StoredVideoObservations } from '../types/video-memory.types';
import { videoObservationsPart } from '../utilities/video-observation-memory.utility';

@Injectable()
export class ChatExecutionManager implements OnModuleInit {
  // Admin-managed FILE_WRITER models (F0). A plain instance, like the other
  // per-request clients, so the manager's constructor stays unchanged.
  private readonly fileWriterCandidates = new FileWriterCandidatesClient();
  // Key-credit pre-flight (OpenRouter 402). A plain instance like the other
  // per-request clients; it makes no call for a provider without credit endpoints.
  private readonly providerCreditHeadroom = new ProviderCreditHeadroomClient();
  // In-memory-only breaker for hand-built instances (specs); Nest injects the
  // Redis-shared one below (ADR-125 addendum).
  private readonly localProviderBreaker = new ProviderCircuitBreakerManager();
  // Learned "model X rejects sampling parameter Y" (process-wide, TTL'd).
  private readonly samplingSupport = new SamplingParameterSupportManager();

  // Compare-lane holds that were sized for the cache-write premium (ADR-153).
  // Identity-keyed: the hold object travels unchanged to the lane's own call.
  private readonly holdsCoveringCachePremium = new WeakSet<PaygHold>();
  // Caller-taken holds already handed to a paid pass or given back (see `withCallerHold`).
  private readonly takenCallerHolds = new WeakSet<PaygHold>();
  // Hidden thinking a failed stream had already reported, keyed by the error it ended with (ADR-267).
  private readonly thinkingOfFailedStreams = new WeakMap<Error, UnbilledThinkingSpend>();

  private readonly logger = new Logger(ChatExecutionManager.name);
  private readonly modelExposure = new ModelExposureClient();
  private readonly authorizationMetrics = new ModelAuthorizationMetricsService();
  // Marks the async chain of an already-slotted generation call, so a nested re-entry into this
  // chokepoint (a plugin tool-loop round, a media tool-loop round, the vision helper's own call) never
  // takes a second concurrency slot for what is still one user-initiated generation. A genuinely
  // sibling call — each Compare lane's own `callProvider` — runs on its own async chain and still gets
  // its own slot (docs/11-runbooks/dos-resilience-controls.md §3).
  private readonly generationConcurrencyContext = new AsyncLocalStorage<boolean>();

  constructor(
    private readonly contextAssembly: ContextAssemblyManager,
    private readonly qualityCheckManager: QualityCheckManager,
    private readonly judgeRefereeManager: JudgeRefereeManager,
    private readonly chatStreamService: ChatStreamService,
    private readonly searchFirstManager: SearchFirstManager,
    private readonly accessControlService: AccessControlService,
    private readonly geminiFilesApiManager: GeminiFilesApiManager,
    private readonly localModelSelection?: LocalModelSelectionService,
    private readonly providerStreamExecutor?: ProviderStreamExecutor,
    private readonly streamCancellation?: StreamCancellationService,
    // Optional so the many specs that build this manager by hand keep their
    // shape; without it every lane keeps the provider-level behaviour that
    // predates per-model capability (ADR-120). Nest always supplies it.
    @Optional() private readonly attachmentDelivery?: AttachmentDeliveryManager,
    // Optional for the same reason. Without it a lane that cannot see keeps
    // the OCR text + honest note (ADR-120 batch 5).
    @Optional() private readonly visionHelper?: VisionHelperManager,
    // Optional for the same reason. Without it a video on the frames +
    // transcript strategy gets its transcript and the honest "frames could
    // not be viewed" note (multimodal batch 8).
    @Optional() private readonly videoDelivery?: VideoDeliveryManager,
    // Optional for the same reason. Without it there is no output-ceiling
    // pre-clamp; an output-limit refusal is still retried once (ADR-125).
    @Optional() private readonly modelOutputLimits?: ModelOutputLimitClient,
    // Optional for the same reason. Without it the account-exhaustion breaker
    // is per replica, in memory (the pre-addendum behaviour).
    @Optional() private readonly sharedProviderBreaker?: ProviderCircuitBreakerManager,
    // Optional for the same reason. Without it a VIDEO_* provider falls through to
    // the chat path (ADR-137).
    @Optional() private readonly videoGeneration?: VideoGenerationManager,
    // Optional for the same reason. Without it a retired model is still
    // substituted, just never reported to connector-service (ADR-151).
    @Optional() private readonly modelUnavailable?: ModelUnavailableClient,
    // Optional for the same reason. Without it no call is ever sent for prompt
    // caching (F093): every Anthropic call keeps the OpenAI-compatible path.
    @Optional() private readonly promptCachePolicy?: PromptCachePolicyService,
    // Optional for the same reason. Without it @mentioned plugins are ignored and the
    // message answers as plain chat (rule 59: every surface reaches this chokepoint).
    @Optional() private readonly pluginToolLoop?: PluginToolLoopManager,
    @Optional() private readonly mediaToolLoop?: MediaToolLoopManager,
    // Videos among a search's results (ADR-271). Optional for the same reason as the others.
    @Optional() private readonly contextGateway?: ChatContextGatewayManager,
    // Optional for the same reason. Without it no per-user concurrency cap is enforced at all
    // (the pre-fix behaviour); Nest always supplies it.
    @Optional() private readonly generationConcurrency?: GenerationConcurrencyService,
  ) {}

  private get providerBreaker(): ProviderCircuitBreakerManager {
    return this.sharedProviderBreaker ?? this.localProviderBreaker;
  }

  /**
   * The per-user concurrency cap on simultaneous AI generation calls
   * (docs/11-runbooks/dos-resilience-controls.md §3). Acquires a slot only for
   * the outermost call of this chokepoint on this async chain; a nested re-entry (plugin/media tool
   * loop round, the vision helper's own call) reuses the outer slot instead of taking a second one.
   */
  private async withGenerationConcurrency<T>(
    userId: string | undefined,
    work: () => Promise<T>,
  ): Promise<T> {
    if (
      this.generationConcurrency === undefined ||
      userId === undefined ||
      userId.length === 0 ||
      this.generationConcurrencyContext.getStore() === true
    ) {
      return work();
    }
    const slot = await this.generationConcurrency.acquire(userId);
    if (!slot.acquired) {
      throw new GenerationConcurrencyExceededException();
    }
    try {
      return await this.generationConcurrencyContext.run(true, work);
    } finally {
      await this.generationConcurrency.release(userId, slot.slotId);
    }
  }

  /**
   * The helper vision call, through this chokepoint with the hold the helper
   * manager took: `hold.maxOutputTokens` goes to the provider, finalize on
   * measured usage, release on a throw. Its own surface, never the lane's.
   */
  private readonly invokeVisionHelper: VisionHelperInvoker = async (call) =>
    this.callProvider(
      call.provider,
      call.model,
      call.context,
      Date.now(),
      false,
      undefined,
      undefined,
      {
        fastPathEnabled: false,
        applyShortResponseConstraint: false,
        maxOutputTokens: call.hold.maxOutputTokens,
      },
      TokenLedgerContext.CHAT,
      {
        surface: PaygSurface.VISION_HELPER,
        workflow: PAYG_WORKFLOW_VISION_HELPER,
        requestId: call.requestId,
        hold: call.hold,
      },
    );

  onModuleInit(): void {
    this.judgeRefereeManager.setExecutionManager(this);
  }

  async execute(
    payload: MessageRoutedData,
    context: AssembledContext,
    threadSettings?: ThreadSettings,
    crawlRetrieval?: CrawlRetrievalContext,
  ): Promise<LlmResponse> {
    const prepared = await this.prepareExecution(payload, context, threadSettings, crawlRetrieval);
    const { candidates } = prepared;
    const chain = newCandidateChainState();

    for (let i = 0; i < candidates.length; i++) {
      const candidate = candidates.at(i);
      if (!candidate || this.skipChainCandidate(candidate, i, payload, chain)) {
        continue;
      }
      this.logger.debug(
        `execute: trying candidate ${String(i + 1)}/${String(candidates.length)} - ${candidate.provider}/${candidate.model}`,
      );
      const attemptStartedAt = new Date().toISOString();
      const attemptStartMs = Date.now();
      const outcome = await this.runCandidate({
        candidate,
        candidateIndex: i,
        candidates,
        payload,
        context,
        executionContext: prepared.executionContext,
        executionOptions: prepared.executionOptions,
        threadSettings,
        startTime: prepared.startTime,
        userPrompt: prepared.userPrompt,
        reRouteAttempt: chain.reRouteAttempt,
        reRouteReasons: chain.reRouteReasons,
      });
      chain.attempts.push(
        this.buildAttemptRecord(candidate, i, attemptStartedAt, attemptStartMs, outcome),
      );
      if (outcome.kind === 'success') {
        return this.succeedChain(outcome.response, candidate, i, payload, prepared, chain);
      }
      await this.absorbChainFailure(outcome, candidate, i, payload, chain, context.userId);
    }

    // A chain that ended on a credit refusal shows that refusal (the upgrade
    // notice), not a list of models to retry: none of them was the problem.
    return isPickedModelTurn(payload) && chain.creditRefusal === null
      ? this.failPickedModelExecution(
          chain.lastError,
          chain.attempts,
          payload,
          chain.failedProviders,
        )
      : this.failExecution(chain.creditRefusal ?? chain.lastError, chain.attempts);
  }

  // Everything `execute` settles before the first provider is dialled: the
  // candidate chain, the options, the context the models will see, and the
  // optional search-first enrichment.
  private async prepareExecution(
    payload: MessageRoutedData,
    context: AssembledContext,
    threadSettings: ThreadSettings | undefined,
    crawlRetrieval: CrawlRetrievalContext | undefined,
  ): Promise<PreparedExecution> {
    this.logger.log(
      `execute: starting for message ${payload.messageId} with provider=${payload.selectedProvider} model=${payload.selectedModel}`,
    );
    assertNotPrivacyRefused(payload.routingRefusalCode);
    if (payload.selectedProvider === 'UNAVAILABLE') {
      // The plan refused and nothing is down: do not tell the user to enable a connector.
      if (payload.routingRefusalCode === BillingErrorCode.MODEL_NOT_ALLOWED_FOR_PLAN) {
        throw new BusinessException(
          PLAN_ROUTING_REFUSED_MESSAGE,
          BillingErrorCode.MODEL_NOT_ALLOWED_FOR_PLAN,
          HttpStatus.FORBIDDEN,
        );
      }
      throw new BusinessException(
        'No reachable AI text model is available. Enable a cloud connector or start a local model runtime, then retry.',
        'NO_REACHABLE_EXECUTION_MODEL',
      );
    }
    if (payload.routingMode === 'AUTO') {
      this.chatStreamService.emitRouterStarted(payload.threadId, payload.routerModel);
    }
    const startTime = Date.now();
    const candidates = resolveVideoAttachmentCandidates(
      payload,
      context,
      this.buildCandidateChain(payload, payload.routingMode),
      hasVideoAttachment(context)
        ? await this.attachmentDelivery?.resolveVideoRouting(
            payload.selectedProvider,
            payload.selectedModel,
          )
        : undefined,
    );
    const userPrompt = this.extractUserPrompt(context);
    const executionOptions = await this.applyQuotaCeiling(
      context.userId,
      userPrompt,
      this.resolveExecutionOptions(
        payload,
        userPrompt,
        threadSettings,
        crawlRetrieval,
        this.hasGroundingMaterial(context),
      ),
    );
    const baseExecutionContext = this.buildExecutionContext(
      context,
      executionOptions.fastPathEnabled,
    );
    const { executionContext, searchOutcome } = await this.maybeRunSearchFirst(
      payload,
      baseExecutionContext,
      userPrompt,
    );
    this.logger.debug(`execute: built candidate chain with ${String(candidates.length)} providers`);
    this.logger.debug(
      `execute: options fastPath=${String(executionOptions.fastPathEnabled)} maxOutputTokens=${String(executionOptions.maxOutputTokens)}`,
    );
    return { startTime, candidates, userPrompt, executionOptions, executionContext, searchOutcome };
  }

  // True when this candidate must not be dialled. A candidate that goes ahead on
  // a picked-model turn also uses up one substitute.
  private skipChainCandidate(
    candidate: { provider: string; model: string },
    index: number,
    payload: MessageRoutedData,
    chain: CandidateChainState,
  ): boolean {
    const label = `${candidate.provider}/${candidate.model}`;
    if (skipsAfterCreditStop(chain.creditStopped)) {
      this.logger.debug(`execute: skipping ${label} (credit refused and the user chose to stop)`);
      return true;
    }
    if (chain.creditRefusedProviders.has(candidate.provider.toUpperCase())) {
      this.logger.debug(`execute: skipping ${label} (credit already refused for this provider)`);
      return true;
    }
    if (skipsMeteredAfterRefusal(chain.creditGone, candidate)) {
      this.logger.debug(
        `execute: skipping ${label} (credit already refused, only included models can answer)`,
      );
      return true;
    }
    if (isPickedModelTurn(payload) && index > 0) {
      const skip = pickedCandidateSkipReason(
        candidate,
        chain.failedProviders,
        chain.substituteAttempts,
      );
      if (skip !== null) {
        this.logger.debug(`execute: skipping substitute ${label} (${skip})`);
        return true;
      }
      chain.substituteAttempts++;
    }
    return false;
  }

  // The first answer that comes back ends the chain, stamped with how it got there.
  private succeedChain(
    response: LlmResponse,
    candidate: { provider: string; model: string },
    index: number,
    payload: MessageRoutedData,
    prepared: PreparedExecution,
    chain: CandidateChainState,
  ): LlmResponse {
    const creditAnswer = creditFallbackPart(chain.creditRefusalRecord, candidate);
    return this.stampWorkflowMetadata(
      {
        ...response,
        attempts: chain.attempts,
        // The credit notice already says why this model answered; a second
        // "X failed" notice would only repeat it.
        ...(creditAnswer.creditFallback === undefined
          ? pickedModelFallbackPart(payload, candidate, index, chain.attempts)
          : creditAnswer),
      },
      payload,
      prepared.searchOutcome,
    );
  }

  // Records a candidate that did not answer, or throws when its failure ends the chain.
  private async absorbChainFailure(
    outcome: Exclude<CandidateOutcome, { kind: 'success' }>,
    candidate: { provider: string; model: string },
    index: number,
    payload: MessageRoutedData,
    chain: CandidateChainState,
    userId: string | undefined,
  ): Promise<void> {
    if (outcome.kind === 'reRoute') {
      chain.reRouteReasons = [...chain.reRouteReasons, ...outcome.reasons];
      chain.reRouteAttempt++;
      return;
    }
    if (this.isPaygRefusal(outcome.error)) {
      chain.creditRefusal ??= outcome.error;
      chain.creditRefusalRecord = noteCreditRefusal(
        chain.creditRefusalRecord,
        candidate,
        outcome.error,
      );
      chain.creditGone ||= !refusalSparesCheaperModels(creditFallbackReason(outcome.error));
      // A refusal costs nothing, so it must not use up the substitute allowance.
      if (isPickedModelTurn(payload) && index > 0) {
        chain.substituteAttempts--;
      }
      chain.creditRefusedProviders.add(candidate.provider.toUpperCase());
      chain.lastError = outcome.error;
      chain.creditStopped ||= await this.userChoseCreditStop(userId);
      return;
    }
    if (this.endsCandidateChain(outcome.error, payload, index)) {
      throw outcome.error;
    }
    if (isPickedModelTurn(payload) && isProviderWideFailure(outcome.error)) {
      chain.failedProviders.add(candidate.provider.toUpperCase());
    }
    chain.lastError = outcome.error;
  }

  /**
   * The user's choice when a credit model is used up (ADR-161). Read only once a refusal has
   * happened, so a turn that never meets one pays no lookup. Any failure to read it keeps
   * today's behaviour (FALLBACK): the setting can only ever narrow, never break, a turn.
   */
  private async userChoseCreditStop(userId: string | undefined): Promise<boolean> {
    if (userId === undefined || userId.length === 0) {
      return false;
    }
    try {
      return creditFallbackStops(await this.accessControlService.creditFallbackModeFor(userId));
    } catch (error: unknown) {
      this.logger.warn(
        `userChoseCreditStop: mode unreadable for user=${userId}, falling back — ${error instanceof Error ? error.message : String(error)}`,
      );
      return false;
    }
  }

  /**
   * Whether this failure ends the chain instead of moving to the next candidate.
   *
   * AUTO: a credit refusal does NOT end it (handled in the loop): the next
   * candidate may be an included or local model that needs no credit. When the
   * whole chain fails, the first refusal is the error shown, so the upgrade
   * notice is not buried behind whichever candidate happened to be last.
   *
   * A PICKED model (MANUAL_MODEL): a provider failure moves on to a substitute,
   * and so does a credit refusal (402, decided 2026-10-07): when the credit or
   * free requests are used up the turn moves to an included (no-credit) model and
   * the answer carries `creditFallback` so the user is told. Plan/exposure (403)
   * and quota (429) refusals are still the user's answer and are shown as
   * themselves. If no included model is on offer the credit refusal is what the
   * user sees, as before.
   */
  private endsCandidateChain(error: unknown, payload: MessageRoutedData, index: number): boolean {
    return isPickedModelTurn(payload) && index === 0 && !isSubstitutableFailure(error);
  }

  /**
   * Every candidate of a picked-model turn failed: one translated error that
   * names the pick and carries up to three usable models to retry with (none
   * already tried). The English sentence stays the chain's safe sentence.
   */
  private failPickedModelExecution(
    lastError: unknown,
    attempts: AttemptRecord[],
    payload: MessageRoutedData,
    failedProviders: ReadonlySet<string>,
  ): never {
    const base = this.buildChainFailureError(lastError, attempts);
    const suggestions = suggestedModelsAfterFailure(payload, attempts, failedProviders);
    // Nothing was tried after the pick and nothing is on offer: the pick's own
    // (already translated) error stands, exactly as before this feature.
    if (attempts.length <= 1 && suggestions.length === 0) {
      return this.failExecution(lastError, attempts);
    }
    const baseMessage = base instanceof Error ? base.message : PROVIDER_REQUEST_FAILED_MESSAGE;
    const error = new PickedModelFailedException(
      describePickedModelFailure(payload, attempts, baseMessage),
      payload.selectedProvider,
      payload.selectedModel,
      suggestions,
    );
    this.logger.warn(
      `failPickedModelExecution: ${payload.selectedProvider}/${payload.selectedModel} and ${String(Math.max(0, attempts.length - 1))} substitute(s) failed; suggesting ${error.suggestedModels.map((entry) => `${entry.provider}/${entry.model}`).join(',') || 'none'}`,
    );
    return this.failExecution(error, attempts);
  }

  // Phase 5 — converts the existing CandidateOutcome union into the
  // shared AttemptRecord shape so the FE drawer + (eventually) the
  // RoutingDecision row can render a uniform per-attempt log.
  private buildAttemptRecord(
    candidate: { provider: string; model: string },
    index: number,
    startedAt: string,
    startMs: number,
    outcome: CandidateOutcome,
  ): AttemptRecord {
    const durationMs = Date.now() - startMs;
    if (outcome.kind === 'success') {
      return {
        attemptIndex: index,
        provider: candidate.provider,
        model: candidate.model,
        startedAt,
        durationMs,
        status: 'SUCCESS',
        qualityScore: null,
      };
    }
    return outcome.kind === 'reRoute'
      ? {
          attemptIndex: index,
          provider: candidate.provider,
          model: candidate.model,
          startedAt,
          durationMs,
          status: 'RE_ROUTE',
          qualityReasons: outcome.reasons,
          qualityScore: null,
        }
      : {
          attemptIndex: index,
          provider: candidate.provider,
          model: candidate.model,
          startedAt,
          durationMs,
          status: 'FAILURE',
          qualityScore: null,
          errorMessage: (outcome.error as Error | undefined)?.message ?? null,
        };
  }

  // Phase 6 — stamps workflow + search-first telemetry onto every
  // successful response so the FE can show the workflow badge and the
  // SEARCH_FIRST outcome banner without re-querying anything.
  private stampWorkflowMetadata(
    response: LlmResponse,
    payload: MessageRoutedData,
    searchOutcome: SearchFirstOutcome | null,
  ): LlmResponse {
    return {
      ...response,
      workflow: payload.selectedWorkflow ?? null,
      workflowReason: payload.workflowReason ?? null,
      ...(searchOutcome === null
        ? {}
        : {
            searchFirst: {
              applied: searchOutcome.applied,
              resultCount: searchOutcome.results.length,
              runId: searchOutcome.runId,
              warning: searchOutcome.warning,
            },
          }),
    };
  }

  private async runCandidate(args: RunCandidateArgs): Promise<CandidateOutcome> {
    try {
      return await this.runCandidateInner(args);
    } catch (error: unknown) {
      if (error instanceof BusinessException && error.code === 'STREAM_CANCELLED') {
        throw error;
      }
      this.emitCandidateFailure(
        error,
        args.candidate,
        args.candidateIndex,
        args.candidates,
        args.payload,
      );
      return { kind: 'failure', error };
    }
  }

  private async runCandidateInner(args: RunCandidateArgs): Promise<CandidateOutcome> {
    const response = await this.invokeProviderWithProgress(
      args.candidate,
      args.executionContext,
      args.startTime,
      args.candidateIndex,
      args.threadSettings,
      args.payload,
      args.executionOptions,
    );
    const envelopeFailure = this.failOnProviderErrorEnvelope(response, args);
    if (envelopeFailure !== null) {
      return envelopeFailure;
    }
    if (response.finishReason === 'cancelled') {
      return {
        kind: 'success',
        response: {
          ...response,
          ...this.buildExecutionMetadata(args.executionOptions, false),
        },
      };
    }
    const escalation = await this.maybeEscalateFastPath(
      response,
      args.candidate,
      args.context,
      args.payload,
      args.executionOptions,
      args.threadSettings,
      args.startTime,
      args.candidateIndex,
    );
    const finalProviderResponse = escalation.response;
    const fastPathEscalated = escalation.escalated;
    if (finalProviderResponse.finishReason === 'cancelled') {
      // Stop: no quality re-route and no review, each of which would call another model.
      return {
        kind: 'success',
        response: {
          ...finalProviderResponse,
          ...this.buildExecutionMetadata(args.executionOptions, fastPathEscalated),
        },
      };
    }

    if (this.isGenerationResponse(finalProviderResponse)) {
      return {
        kind: 'success',
        response: {
          ...finalProviderResponse,
          ...this.buildExecutionMetadata(args.executionOptions, fastPathEscalated),
        },
      };
    }

    const qualityOutcome = this.evaluateQuality({
      response,
      finalProviderResponse,
      candidate: args.candidate,
      candidates: args.candidates,
      candidateIndex: args.candidateIndex,
      payload: args.payload,
      context: args.context,
      executionOptions: args.executionOptions,
      threadSettings: args.threadSettings,
      userPrompt: args.userPrompt,
      reRouteAttempt: args.reRouteAttempt,
      reRouteReasons: args.reRouteReasons,
    });
    return qualityOutcome.kind === 'reRoute'
      ? qualityOutcome
      : this.finalizeWithJudge(
          qualityOutcome.response,
          args.context,
          args.payload,
          args.threadSettings,
          args.executionOptions,
          fastPathEscalated,
        );
  }

  // A provider can answer 200 with an error body. Gemini returned a
  // RESOURCE_EXHAUSTED envelope that was stored and shown as the assistant's
  // reply, and because nothing threw, the chain never advanced to a provider
  // that was working. Treat it as this candidate failing so the next one runs.
  private failOnProviderErrorEnvelope(
    response: LlmResponse,
    args: RunCandidateArgs,
  ): CandidateOutcome | null {
    if (
      response.finishReason === 'cancelled' ||
      this.isGenerationResponse(response) ||
      !isProviderErrorResponse(response.content)
    ) {
      return null;
    }
    const reason = describeProviderErrorResponse(response.content);
    const error = new BusinessException(reason, 'PROVIDER_ERROR_RESPONSE');
    this.emitCandidateFailure(
      error,
      args.candidate,
      args.candidateIndex,
      args.candidates,
      args.payload,
    );
    return { kind: 'failure', error };
  }

  private async invokeProviderWithProgress(
    candidate: { provider: string; model: string },
    executionContext: AssembledContext,
    startTime: number,
    candidateIndex: number,
    threadSettings: ThreadSettings | undefined,
    payload: MessageRoutedData,
    executionOptions: ExecutionOptions,
  ): Promise<LlmResponse> {
    this.chatStreamService.emitProviderSelected(
      payload.threadId,
      candidate.provider,
      candidate.model,
    );

    // Rich streaming path: when the executor + cancellation registry are wired
    // and the provider is streamable, emit live content/reasoning/metric deltas
    // instead of the legacy fake "still working" heartbeat. Falls back to the
    // buffered path for non-streamable providers (image/file-gen) or in tests.
    const streamContext: StreamContext = {
      threadId: payload.threadId,
      messageId: payload.messageId,
    };
    // Mid-generation crawl retrieval (ADR-093): checked before the streaming
    // decision below, because Ollama Cloud is otherwise streamable and this
    // path deliberately is not — the agentic loop needs the full response
    // per turn to see `tool_calls`, which a token-by-token stream does not
    // expose the same way. Buffered-with-heartbeat is the same degraded (but
    // fully supported) UX every non-streamable candidate already gets below.
    const retrievalResponse = await this.tryRunCrawlRetrievalTurn(
      candidate,
      executionContext,
      startTime,
      candidateIndex,
      threadSettings,
      payload,
      executionOptions,
    );
    if (retrievalResponse !== null) {
      return retrievalResponse;
    }
    // A message that @mentioned plugins needs whole responses to see tool calls, so it
    // takes the buffered path below, which runs the plugin tool loop in `callProvider`.
    if (
      this.canStreamCandidate(candidate.provider) &&
      !hasPluginRefs(executionContext) &&
      !this.offersMediaTools(
        executionContext,
        candidate.provider,
        candidate.model,
        executionOptions,
      )
    ) {
      return this.streamCandidate(
        candidate,
        executionContext,
        startTime,
        candidateIndex > 0,
        threadSettings,
        executionOptions,
        streamContext,
      );
    }

    return this.runBufferedAnswer(
      candidate,
      executionContext,
      payload.threadId,
      (context) =>
        this.callProvider(
          candidate.provider,
          candidate.model,
          context,
          startTime,
          candidateIndex > 0,
          threadSettings,
          payload.routingMode,
          executionOptions,
        ),
      executionOptions,
    );
  }

  /** The buffered answer of a candidate, with the "still working" heartbeat and, for Ollama, the turn's Stop. */
  private async runBufferedAnswer(
    candidate: { provider: string; model: string },
    context: AssembledContext,
    threadId: string,
    answer: (context: AssembledContext) => Promise<LlmResponse>,
    executionOptions: ExecutionOptions,
  ): Promise<LlmResponse> {
    this.chatStreamService.emitResponseStreaming(threadId, candidate.provider, candidate.model);
    const stopProgressHeartbeat = this.chatStreamService.startResponseProgressHeartbeat(
      threadId,
      candidate.provider,
      candidate.model,
    );
    try {
      // The media tool loop holds the thread's Stop key itself.
      return this.offersMediaTools(context, candidate.provider, candidate.model, executionOptions)
        ? await answer(context)
        : await this.underTurnStop(candidate.provider, context, threadId, answer);
    } finally {
      stopProgressHeartbeat();
    }
  }

  /**
   * `null` when this candidate does not qualify — everything except Ollama
   * Cloud with at least one crawled page for this turn — so the caller
   * falls through to its normal streaming/buffered decision unchanged.
   * Split out of `invokeProviderWithProgress` purely to keep that method
   * under the file's line-count budget.
   */
  private async tryRunCrawlRetrievalTurn(
    candidate: { provider: string; model: string },
    executionContext: AssembledContext,
    startTime: number,
    candidateIndex: number,
    threadSettings: ThreadSettings | undefined,
    payload: MessageRoutedData,
    executionOptions: ExecutionOptions,
  ): Promise<LlmResponse | null> {
    if (
      candidate.provider !== OLLAMA_CONNECTOR_PROVIDER ||
      (executionOptions.crawlRetrieval?.pages.length ?? 0) === 0
    ) {
      return null;
    }
    this.chatStreamService.emitResponseStreaming(
      payload.threadId,
      candidate.provider,
      candidate.model,
    );
    const stopHeartbeat = this.chatStreamService.startResponseProgressHeartbeat(
      payload.threadId,
      candidate.provider,
      candidate.model,
    );
    try {
      return await this.underTurnStop(
        candidate.provider,
        executionContext,
        payload.threadId,
        (context) =>
          this.runOllamaCloudRetrievalTurn(
            candidate,
            context,
            startTime,
            candidateIndex > 0,
            payload,
            threadSettings,
            executionOptions,
          ),
      );
    } finally {
      stopHeartbeat();
    }
  }

  /**
   * Ollama Cloud, offered a `get_crawled_page` tool for this turn's
   * SITE_CRAWL pages, via `runOllamaCloudToolLoop`.
   *
   * Deliberately bypasses `callProvider`: that chokepoint places ONE PAYG
   * hold before dispatch, but the loop places its OWN hold per turn
   * (`<run>:turn:<n>`) — going through both would bill the same completion
   * twice. `runOllamaCloudToolLoop`'s own doc comment states this
   * constraint; this method is the "entered directly" caller it expects.
   * `assertExposedForExecution` and `recordChokepointUsage` are the two
   * pieces of `callProvider`/`dispatchProvider` this path still needs for
   * itself — the security gate every candidate must pass, and the daily
   * token-allowance record every completion must leave regardless of which
   * chokepoint it went through.
   */
  private async runOllamaCloudRetrievalTurn(
    candidate: { provider: string; model: string },
    context: AssembledContext,
    startTime: number,
    usedFallback: boolean,
    payload: MessageRoutedData,
    threadSettings: ThreadSettings | undefined,
    executionOptions: ExecutionOptions,
  ): Promise<LlmResponse> {
    await this.assertExposedForExecution(candidate.provider, candidate.model);
    if (executionOptions.crawlRetrieval === undefined) {
      throw new BusinessException(
        'runOllamaCloudRetrievalTurn called without crawlRetrieval',
        'INTERNAL_ERROR',
      );
    }
    // Each page carries the number the evidence block gave it, so a page read again is cited as itself.
    const crawlRetrieval = numberCrawlPages(
      executionOptions.crawlRetrieval,
      context.researchEvidence,
    );
    const { baseUrl, apiKey, gatewayHeaders } = await this.resolveProviderConfig(
      candidate.provider,
    );
    const initialBody = this.buildOllamaChatRequestBody(
      candidate.model,
      context,
      threadSettings,
      executionOptions,
    );
    initialBody.tools = [
      ...(initialBody.tools ?? []),
      buildGetCrawledPageToolDefinition(crawlRetrieval),
    ];
    const holdLedger: ToolLoopHoldLedger = { settled: [], unsettled: 0 };
    const response = await this.runOllamaCloudToolLoop({
      holdLedger,
      provider: candidate.provider,
      model: candidate.model,
      initialBody,
      baseUrl,
      apiKey,
      gatewayHeaders,
      startTime,
      usedFallback,
      context,
      streamThreadId: payload.threadId,
      crawlRetrieval,
    });
    void this.recordChokepointUsage(
      context.userId,
      response,
      holdLedger.unsettled === 0 ? holdLedger.settled : [],
    );
    return { ...response, tokenContext: TokenLedgerContext.CHAT };
  }

  // True when this call is offered the media tools (generate_image / generate_video /
  // generate_audio). Tool calls need a whole response, so such a turn is never streamed.
  private offersMediaTools(
    context: AssembledContext,
    provider: string,
    model: string,
    executionOptions: ExecutionOptions | undefined,
  ): boolean {
    return (
      this.mediaToolLoop !== undefined &&
      wantsMediaTools(context, provider, model, executionOptions)
    );
  }

  // Runs the media tool loop: each model round is one chokepoint call of its own, and a clear
  // media request on a plan without media gets the same upgrade notice the router path gives.
  private runMediaToolLoop(
    target: {
      provider: string;
      model: string;
      startTime: number;
      usedFallback: boolean;
      threadSettings: ThreadSettings | undefined;
      routingMode: string | undefined;
    },
    call: {
      laneInput: AssembledContext;
      executionOptions: ExecutionOptions | undefined;
      tokenContext: TokenLedgerContext | undefined;
      paygCall: PaygCallOptions | undefined;
    },
  ): Promise<LlmResponse> {
    const { provider, model, startTime, usedFallback, threadSettings, routingMode } = target;
    const loop = this.mediaToolLoop;
    if (loop === undefined) {
      throw new BusinessException('Media tool loop unavailable', 'MEDIA_TOOLS_NOT_AVAILABLE');
    }
    return loop.run({
      context: call.laneInput,
      executionOptions: call.executionOptions,
      planRefusal: () =>
        imagePlanRefusalResponse(
          IMAGE_GENERATION_PLAN_FEATURE,
          provider,
          model,
          startTime,
          usedFallback,
        ),
      callModel: (round) =>
        this.callProvider(
          provider,
          model,
          round.context,
          startTime,
          usedFallback,
          threadSettings,
          routingMode,
          round.options,
          call.tokenContext,
          paygForPluginRound(call.paygCall, round.round),
        ),
    });
  }

  // True only when the rich streaming dependencies are present AND the provider
  // produces text token streams. Image/file-generation providers never stream.
  private canStreamCandidate(provider: string): boolean {
    if (this.providerStreamExecutor === undefined || this.streamCancellation === undefined) {
      return false;
    }
    if (isGenerationProvider(provider)) {
      return false;
    }
    return true;
  }

  /**
   * Whether this call is sent as Gemini's native generateContent body. A turn
   * carrying a native tool catalog never is (the native schema subset rejects
   * the tool schemas), so body, URL, headers and parser all read this one
   * answer.
   */
  private usesGeminiNativeBody(
    provider: string,
    context: AssembledContext,
    executionOptions: ExecutionOptions | undefined,
  ): boolean {
    return (
      !this.hasNativeToolCatalog(executionOptions) &&
      this.shouldUseGeminiNativeRequest(provider, context)
    );
  }

  private shouldUseGeminiNativeRequest(provider: string, context: AssembledContext): boolean {
    return (
      provider === GEMINI_PROVIDER &&
      (AppConfig.get().ENABLE_GEMINI_FILES_API ||
        hasVideoAttachment(context) ||
        // A NATIVE_AUDIO decision is only true if the audio really rides the
        // payload, and only the native request carries it (rule 42 item 22).
        hasNativeAudioDelivery(context))
    );
  }

  // Dispatches a streamable candidate to the right transport: native SSE for
  // cloud + llama.cpp, native NDJSON for the Ollama connector, and a simulated
  // chunked replay for local Ollama (ollama-service has no streaming endpoint).
  // Public entry used by the parallel/compare flow to stream ONE model on its
  // own lane. Falls back to the buffered call for non-streamable providers.
  async streamModelForLane(
    provider: string,
    model: string,
    context: AssembledContext,
    startTime: number,
    threadSettings: ThreadSettings | undefined,
    streamContext: StreamContext,
    paygCall?: PaygCallOptions,
  ): Promise<LlmResponse> {
    return !this.canStreamCandidate(provider) ||
      hasPluginRefs(context) ||
      this.offersMediaTools(context, provider, model, undefined)
      ? this.callProvider(
          provider,
          model,
          // The buffered path (plugins, media tools, a provider that cannot stream) must stop with the lane too.
          withCallDeadline(context, streamContext.abortSignal),
          startTime,
          false,
          threadSettings,
          undefined,
          undefined,
          TokenLedgerContext.COMPARE,
          paygCall,
        )
      : this.streamCandidate(
          { provider, model },
          context,
          startTime,
          false,
          threadSettings,
          undefined,
          streamContext,
          TokenLedgerContext.COMPARE,
          paygCall,
        );
  }

  /**
   * The streaming twin of the `callProvider` chokepoint.
   *
   * Every SSE hop - single chat, a compare lane, a simulated local replay -
   * arrives here, so the hold is placed before the stream opens and settled
   * from the usage frame the provider sends at the end. A stream that dies
   * before any usage frame releases: the user watched a spinner, and a spinner
   * is not something to charge for.
   */
  private async streamCandidate(
    candidate: { provider: string; model: string },
    laneInput: AssembledContext,
    startTime: number,
    usedFallback: boolean,
    threadSettings: ThreadSettings | undefined,
    executionOptions: ExecutionOptions | undefined,
    streamContext: StreamContext,
    tokenContext?: TokenLedgerContext,
    paygCall?: PaygCallOptions,
  ): Promise<LlmResponse> {
    return this.withGenerationConcurrency(laneInput.userId, () =>
      this.withCallerHold(paygCall, streamContext.abortSignal, async () => {
        assertLocalOnlyAllows(candidate.provider, candidate.model);
        return this.streamPreparedCandidate(
          candidate,
          laneInput,
          startTime,
          usedFallback,
          threadSettings,
          executionOptions,
          streamContext,
          tokenContext,
          paygCall,
        );
      }),
    );
  }

  /** Attachment delivery once, then the streaming pass with its one recovery retry. */
  private async streamPreparedCandidate(
    candidate: { provider: string; model: string },
    laneInput: AssembledContext,
    startTime: number,
    usedFallback: boolean,
    threadSettings: ThreadSettings | undefined,
    executionOptions: ExecutionOptions | undefined,
    streamContext: StreamContext,
    tokenContext: TokenLedgerContext | undefined,
    paygCall: PaygCallOptions | undefined,
  ): Promise<LlmResponse> {
    // A lane that already ran out of time pays for nothing, not even a helper call.
    streamContext.abortSignal?.throwIfAborted();
    const context = await this.withAttachmentDelivery(
      laneInput,
      candidate.provider,
      candidate.model,
      executionOptions,
    );
    // A credit refusal arrives as the HTTP status of the stream request, before
    // a single token is emitted, so retrying here cannot duplicate output.
    const attempt = (
      options: ExecutionOptions | undefined,
      call: PaygCallOptions | undefined,
    ): Promise<LlmResponse> =>
      this.streamCandidateOnce(
        candidate,
        context,
        startTime,
        usedFallback,
        threadSettings,
        options,
        streamContext,
        tokenContext,
        call,
      );
    return this.withProviderRecovery(
      candidate.provider,
      candidate.model,
      executionOptions,
      paygCall,
      attempt,
      streamContext.abortSignal,
    );
  }

  /** One reserve → stream → settle pass of the streaming chokepoint. */
  private async streamCandidateOnce(
    candidate: { provider: string; model: string },
    context: AssembledContext,
    startTime: number,
    usedFallback: boolean,
    threadSettings: ThreadSettings | undefined,
    requestedOptions: ExecutionOptions | undefined,
    streamContext: StreamContext,
    tokenContext: TokenLedgerContext | undefined,
    paygCall: PaygCallOptions | undefined,
  ): Promise<LlmResponse> {
    const limitedOptions = await this.applyPromptCaching(
      candidate.provider,
      candidate.model,
      await this.applyProviderLimits(
        candidate.provider,
        candidate.model,
        context,
        requestedOptions,
      ),
      paygCall,
    );
    const ledgerContext = tokenContext ?? TokenLedgerContext.CHAT;
    const lab = await this.admitIfLabCall(
      candidate.provider,
      candidate.model,
      context,
      ledgerContext,
      paygCall,
      { requested: limitedOptions },
    );
    const executionOptions = this.withLabCeiling(lab, candidate.provider, context, limitedOptions);
    try {
      return await this.reserveStreamSettle(
        candidate,
        context,
        startTime,
        usedFallback,
        threadSettings,
        executionOptions,
        streamContext,
        ledgerContext,
        paygCall,
        lab,
      );
    } finally {
      lab?.settle(0);
    }
  }

  /** The paid part of one streaming pass: hold, stream, usage record and settlement. */
  private async reserveStreamSettle(
    candidate: { provider: string; model: string },
    context: AssembledContext,
    startTime: number,
    usedFallback: boolean,
    threadSettings: ThreadSettings | undefined,
    executionOptions: ExecutionOptions | undefined,
    streamContext: StreamContext,
    ledgerContext: TokenLedgerContext,
    paygCall: PaygCallOptions | undefined,
    lab: LabCallAdmission | undefined,
  ): Promise<LlmResponse> {
    const requestedMax = this.paygRequestedMaxOutputTokens(
      candidate.provider,
      context,
      executionOptions,
    );
    // Already timed out: no hold (a free-allowance hold would use a slot) and no provider request.
    streamContext.abortSignal?.throwIfAborted();
    const hold = await this.reservePaygHold({
      provider: candidate.provider,
      model: candidate.model,
      context,
      ledgerContext,
      requestedMax,
      paygCall,
      executionOptions,
    });
    let dispatched: LlmResponse;
    try {
      dispatched = await this.dispatchStreamCandidate(
        candidate,
        context,
        startTime,
        usedFallback,
        threadSettings,
        this.applyPaygCeiling(hold, requestedMax, executionOptions),
        streamContext,
      );
    } catch (error: unknown) {
      await this.accessControlService.releaseCredit(
        hold,
        releaseReasonFor(streamContext.abortSignal),
      );
      this.recordFailedStreamThinking(error, context.userId, ledgerContext);
      throw error;
    }
    // Universal token deduction for the streaming path. The buffered
    // `callProvider` path records via `recordChokepointUsage` at the
    // end of the call; this mirror records for EVERY streaming hop
    // (single-chat SSE, parallel/compare lanes via streamModelForLane,
    // simulated local-ollama replays, Ollama Cloud tool-loop wrap-up
    // replays). Tagged with TokenLedgerContext so the ledger row can
    // be attributed to the right mode (chat / compare / etc.). Without
    // this, the streaming path silently bypassed daily-quota consumption
    // - every prompt yesterday on /chat or /chat/compare appeared free.
    const tagged: LlmResponse = {
      ...dispatched,
      tokenContext: dispatched.tokenContext ?? ledgerContext,
      ...(hold.clamped ? { paygClamped: true } : {}),
      ...this.fileDeliveryPart(context, candidate.provider, candidate.model),
    };
    const { recorded } = await this.settlePaygHold(
      hold,
      tagged,
      context.userId,
      streamContext.threadId,
    );
    this.settleLabCall(lab, tagged, recorded);
    return tagged;
  }

  private async dispatchStreamCandidate(
    candidate: { provider: string; model: string },
    context: AssembledContext,
    startTime: number,
    usedFallback: boolean,
    threadSettings: ThreadSettings | undefined,
    executionOptions: ExecutionOptions | undefined,
    streamContext: StreamContext,
  ): Promise<LlmResponse> {
    if (this.shouldUseGeminiNativeRequest(candidate.provider, context)) {
      return this.simulateGeminiNativeStream(
        candidate.provider,
        candidate.model,
        context,
        startTime,
        usedFallback,
        threadSettings,
        executionOptions,
        streamContext,
      );
    }
    if (candidate.provider === OLLAMA_PROVIDER) {
      return this.simulateOllamaStream(
        candidate.model,
        context,
        startTime,
        usedFallback,
        threadSettings,
        executionOptions,
        streamContext,
      );
    }
    return candidate.provider === LLAMACPP_PROVIDER ||
      candidate.provider === LLAMACPP_CONNECTOR_PROVIDER
      ? this.streamLlamacpp(
          candidate.provider,
          candidate.model,
          context,
          startTime,
          usedFallback,
          threadSettings,
          executionOptions,
          streamContext,
        )
      : this.streamCloud(
          candidate.provider,
          candidate.model,
          context,
          startTime,
          usedFallback,
          threadSettings,
          executionOptions,
          streamContext,
        );
  }

  private async streamCloud(
    provider: string,
    model: string,
    context: AssembledContext,
    startTime: number,
    usedFallback: boolean,
    threadSettings: ThreadSettings | undefined,
    executionOptions: ExecutionOptions | undefined,
    streamContext: StreamContext,
  ): Promise<LlmResponse> {
    const isOllamaConnector = provider === OLLAMA_CONNECTOR_PROVIDER;
    if (isOllamaConnector) {
      // Ollama Cloud agentic models loop on tool_calls; the native
      // streaming protocol cannot be re-driven mid-stream after the
      // client executes a tool, so we run the buffered tool loop and
      // replay the final answer as simulated chunks to keep the UI
      // animated end-to-end.
      return this.simulateOllamaCloudStream(
        provider,
        model,
        context,
        startTime,
        usedFallback,
        threadSettings,
        executionOptions,
        streamContext,
      );
    }
    const { baseUrl, apiKey, gatewayHeaders } = await this.resolveProviderConfig(provider);
    const effectiveModel = model;
    const { url, body, protocol, headers, allowedHosts, translateEvent } =
      await this.resolveStreamCloudRequest({
        provider,
        model,
        context,
        threadSettings,
        executionOptions,
        baseUrl,
        apiKey,
        isOllamaConnector,
      });
    return this.runExecutor(
      {
        threadId: streamContext.threadId,
        messageId: streamContext.messageId,
        laneId: streamContext.laneId,
        parallelGroupId: streamContext.parallelGroupId,
        provider,
        model: effectiveModel,
        url,
        allowedHosts,
        headers: withConnectorGatewayHeaders(headers, gatewayHeaders),
        body,
        protocol,
        ...(translateEvent === undefined ? {} : { translateEvent }),
        startMs: startTime,
        promptTokensEstimate: this.estimatePromptTokens(context),
        maxOutputTokens: executionOptions?.maxOutputTokens,
        timeoutMs: AppConfig.get().OLLAMA_GENERATE_TIMEOUT_MS,
      },
      usedFallback,
      executionOptions,
      streamContext.abortSignal,
    );
  }

  private async resolveStreamCloudRequest(args: {
    provider: string;
    model: string;
    context: AssembledContext;
    threadSettings: ThreadSettings | undefined;
    executionOptions: ExecutionOptions | undefined;
    baseUrl: string;
    apiKey: string;
    isOllamaConnector: boolean;
  }): Promise<{
    url: string;
    body: unknown;
    protocol: AiStreamProtocol;
    headers: Record<string, string>;
    allowedHosts: ReadonlySet<string>;
    translateEvent?: StreamEventTranslator;
  }> {
    const config = AppConfig.get();
    const { provider, model, context, threadSettings, executionOptions, baseUrl, apiKey } = args;
    // Every branch below builds its URL from the admin-configured connector
    // baseUrl, which is on no static allowlist. Declared once, from the BASE
    // url — declaring the finished url would check nothing.
    const allowedHosts = declaredHost(baseUrl);
    if (args.isOllamaConnector) {
      // Native Ollama emits `message.tool_calls` complete in a single NDJSON
      // frame rather than fragmented, and the reader accumulates it the same
      // way it does OpenAI deltas.
      return {
        url: `${baseUrl}/chat`,
        allowedHosts,
        body: {
          ...this.buildOllamaChatRequestBody(model, context, threadSettings, executionOptions),
          stream: true,
        },
        protocol: AiStreamProtocol.OLLAMA_NDJSON,
        headers: { Authorization: `Bearer ${apiKey}` },
      };
    }
    if (this.usesAnthropicNativeTransport(provider, executionOptions)) {
      // F093: Anthropic's own Messages stream, with prompt-cache breakpoints.
      return {
        url: buildAnthropicMessagesUrl(baseUrl),
        allowedHosts,
        body: this.buildAnthropicMessagesRequestBody(
          model,
          context,
          threadSettings,
          executionOptions,
          true,
          true,
        ),
        protocol: AiStreamProtocol.ANTHROPIC_SSE,
        headers: buildAnthropicNativeHeaders(apiKey),
      };
    }
    return provider === ANTHROPIC_PROVIDER && config.ENABLE_ANTHROPIC_NATIVE_PDF
      ? {
          url: `${baseUrl}/chat/completions`,
          allowedHosts,
          body: this.buildAnthropicNativeStreamingBody(
            model,
            context,
            threadSettings,
            executionOptions,
          ),
          protocol: AiStreamProtocol.OPENAI_SSE,
          headers: { Authorization: `Bearer ${apiKey}` },
        }
      : {
          ...openAiStreamTarget(
            provider,
            model,
            baseUrl,
            this.buildStreamingChatBody(provider, model, context, threadSettings, executionOptions),
          ),
          allowedHosts,
          protocol: AiStreamProtocol.OPENAI_SSE,
          headers: { Authorization: `Bearer ${apiKey}` },
        };
  }

  private async streamLlamacpp(
    provider: string,
    model: string,
    context: AssembledContext,
    startTime: number,
    usedFallback: boolean,
    threadSettings: ThreadSettings | undefined,
    executionOptions: ExecutionOptions | undefined,
    streamContext: StreamContext,
  ): Promise<LlmResponse> {
    const config = AppConfig.get();
    return this.runExecutor(
      {
        threadId: streamContext.threadId,
        messageId: streamContext.messageId,
        laneId: streamContext.laneId,
        parallelGroupId: streamContext.parallelGroupId,
        provider,
        model,
        url: `${config.LLAMACPP_SERVICE_URL}/api/v1/v1/chat/completions`,
        // ADR-144: llama.cpp inference needs a user JWT or the service token.
        headers: { Authorization: buildInterServiceAuthHeader() },
        body: this.buildStreamingChatBody(
          provider,
          model,
          context,
          threadSettings,
          executionOptions,
        ),
        protocol: AiStreamProtocol.OPENAI_SSE,
        startMs: startTime,
        promptTokensEstimate: this.estimatePromptTokens(context),
        maxOutputTokens: executionOptions?.maxOutputTokens,
        timeoutMs: config.OLLAMA_GENERATE_TIMEOUT_MS,
      },
      usedFallback,
      executionOptions,
      streamContext.abortSignal,
    );
  }

  // Local Ollama has no streaming HTTP endpoint, so we reuse the existing
  // buffered call and replay the result as simulated chunks for a live UI.
  private simulateOllamaStream(
    model: string,
    context: AssembledContext,
    startTime: number,
    usedFallback: boolean,
    threadSettings: ThreadSettings | undefined,
    executionOptions: ExecutionOptions | undefined,
    streamContext: StreamContext,
  ): Promise<LlmResponse> {
    return this.replayOllamaAnswer(
      {
        provider: OLLAMA_PROVIDER,
        model,
        context,
        startTime,
        usedFallback,
        maxOutputTokens: executionOptions?.maxOutputTokens,
        streamContext,
      },
      (callContext, signal) =>
        this.callOllama(
          model,
          callContext,
          startTime,
          usedFallback,
          threadSettings,
          executionOptions,
          signal,
        ),
    );
  }

  // Ollama Cloud streaming path. Native /api/chat streaming cannot be
  // re-driven mid-stream after the client executes a tool_call, so for
  // agentic models (deepseek-v4-pro / kimi-k2 / GLM-5.1) we MUST run
  // the buffered tool loop and replay the final answer as simulated
  // chunks. Non-agentic Ollama Cloud models simply do one buffered
  // call with no tool_calls and the same replay path applies.
  private simulateOllamaCloudStream(
    provider: string,
    model: string,
    context: AssembledContext,
    startTime: number,
    usedFallback: boolean,
    threadSettings: ThreadSettings | undefined,
    executionOptions: ExecutionOptions | undefined,
    streamContext: StreamContext,
  ): Promise<LlmResponse> {
    return this.replayOllamaAnswer(
      {
        provider,
        model,
        context,
        startTime,
        usedFallback,
        maxOutputTokens: executionOptions?.maxOutputTokens,
        streamContext,
      },
      (callContext, signal) =>
        this.callCloudProvider(
          provider,
          model,
          callContext,
          startTime,
          usedFallback,
          threadSettings,
          executionOptions,
          streamContext,
          signal,
        ),
    );
  }

  /**
   * Fetches a whole Ollama answer under the web Stop, then replays it as chunks.
   *
   * Stop aborts the request in flight. A request the model already had ends as the cancelled answer billed on the
   * prompt (never released: start-then-Stop would be free model time); one never sent bills nothing. A Stop during
   * the replay keeps the text shown so far and bills the usage the model reported for the whole answer. A caller's
   * own deadline (a timed-out Compare lane) is not a Stop and keeps throwing, so its hold goes back as TIMEOUT.
   */
  private async replayOllamaAnswer(
    target: SimulatedOllamaTarget,
    fetchAnswer: (context: AssembledContext, signal: AbortSignal) => Promise<LlmResponse>,
  ): Promise<LlmResponse> {
    const cancellation = this.streamCancellation;
    if (cancellation === undefined) {
      throw new BusinessException('Streaming dependencies unavailable', 'STREAM_NOT_AVAILABLE');
    }
    const { context, streamContext } = target;
    const stop = openStreamStop(
      cancellation,
      streamContext.laneId ?? streamContext.threadId,
      streamContext.threadId,
    );
    const signal = withCallerAbort(stop.signal, streamContext.abortSignal);
    let reachedProvider = false;
    try {
      const buffered = await fetchAnswer(
        {
          ...context,
          onProviderDispatch: () => {
            reachedProvider = true;
          },
        },
        signal,
      );
      const replay = await this.providerStreamExecutor?.runSimulated({
        threadId: streamContext.threadId,
        messageId: streamContext.messageId,
        laneId: streamContext.laneId,
        parallelGroupId: streamContext.parallelGroupId,
        provider: target.provider,
        model: buffered.model,
        fullContent: buffered.content,
        // Already split out of the content by parseOllamaChatResponse (GLM's
        // bare </think>, or message.thinking). Replayed first so the live
        // reasoning panel shows it; `buffered.reasoning` is what gets stored.
        ...(buffered.reasoning === undefined ? {} : { reasoningContent: buffered.reasoning }),
        inputTokens: buffered.inputTokens,
        outputTokens: buffered.outputTokens,
        startMs: target.startTime,
        promptTokensEstimate: this.estimatePromptTokens(context),
        maxOutputTokens: target.maxOutputTokens,
        abortSignal: signal,
      });
      return stop.stopped() && replay?.cancelled === true
        ? stoppedReplayResponse(buffered, replay)
        : buffered;
    } catch (error: unknown) {
      if (!stop.stopped() || isAbortedSignal(streamContext.abortSignal)) {
        throw error;
      }
      return this.cancelledCall(target, reachedProvider);
    } finally {
      stop.close();
    }
  }

  /** The answer of an Ollama call Stop ended: nothing delivered, the prompt billed only when the model had it. */
  private cancelledCall(call: CancelledCallSource, reachedProvider: boolean): LlmResponse {
    return {
      content: '',
      provider: call.provider,
      model: call.model,
      inputTokens: reachedProvider ? this.estimatePromptTokens(call.context) : 0,
      outputTokens: 0,
      latencyMs: Date.now() - call.startTime,
      finishReason: 'cancelled',
      usedFallback: call.usedFallback,
    };
  }

  private async simulateGeminiNativeStream(
    provider: string,
    model: string,
    context: AssembledContext,
    startTime: number,
    usedFallback: boolean,
    threadSettings: ThreadSettings | undefined,
    executionOptions: ExecutionOptions | undefined,
    streamContext: StreamContext,
  ): Promise<LlmResponse> {
    const executor = this.providerStreamExecutor;
    const cancellation = this.streamCancellation;
    if (cancellation === undefined) {
      throw new BusinessException('Streaming dependencies unavailable', 'STREAM_NOT_AVAILABLE');
    }
    const stop = openStreamStop(
      cancellation,
      streamContext.laneId ?? streamContext.threadId,
      streamContext.threadId,
    );
    // Stop aborts the key's signal; a timed-out Compare lane aborts the caller's signal.
    const signal = withCallerAbort(stop.signal, streamContext.abortSignal);
    try {
      const buffered = await this.callCloudProvider(
        provider,
        model,
        context,
        startTime,
        usedFallback,
        threadSettings,
        executionOptions,
        streamContext,
        signal,
      );
      if (executor === undefined) {
        return buffered;
      }
      const replay = await executor.runSimulated({
        threadId: streamContext.threadId,
        messageId: streamContext.messageId,
        laneId: streamContext.laneId,
        parallelGroupId: streamContext.parallelGroupId,
        provider,
        model: buffered.model,
        fullContent: buffered.content,
        inputTokens: buffered.inputTokens,
        outputTokens: buffered.outputTokens,
        startMs: startTime,
        promptTokensEstimate: this.estimatePromptTokens(context),
        maxOutputTokens: executionOptions?.maxOutputTokens,
        abortSignal: signal,
      });
      return replay.cancelled
        ? {
            ...buffered,
            content: replay.content,
            outputTokens: replay.outputTokens ?? estimateTokensFromText(replay.content),
            finishReason: 'cancelled',
          }
        : buffered;
    } catch (error: unknown) {
      if (signal.aborted) {
        throw new BusinessException('Generation cancelled', 'STREAM_CANCELLED');
      }
      throw error;
    } finally {
      stop.close();
    }
  }

  private async runExecutor(
    base: Omit<StreamExecutionInput, 'abortSignal'>,
    usedFallback: boolean,
    executionOptions?: ExecutionOptions,
    callerSignal?: AbortSignal,
  ): Promise<LlmResponse> {
    const executor = this.providerStreamExecutor;
    const cancellation = this.streamCancellation;
    if (executor === undefined || cancellation === undefined) {
      throw new BusinessException('Streaming dependencies unavailable', 'STREAM_NOT_AVAILABLE');
    }
    // Lane runs (parallel/compare) register under their laneId so each model
    // can be cancelled independently; single-chat runs key off threadId. A lane
    // also follows the run's thread key, the only key the web Stop can name.
    const stop = openStreamStop(cancellation, base.laneId ?? base.threadId, base.threadId);
    // A caller that gives up on its own clock (a timed-out Compare lane) aborts
    // `callerSignal`; either one stops the provider request, so a lane nobody
    // waits for stops generating.
    const signal = withCallerAbort(stop.signal, callerSignal);
    try {
      const result = await executor.run({ ...base, abortSignal: signal });
      // The stream's protocol determines the tool dialect: an OpenAI-SSE run
      // fragments `arguments` as a JSON string, an Ollama-NDJSON run delivers
      // it as an object. The reader emits whichever its protocol produced.
      const dialect = this.toolDialectForProtocol(base.protocol);
      const toolCalls = this.extractNativeToolCalls(
        result.toolCalls,
        base.provider,
        dialect,
        executionOptions,
      );
      // With no catalog offered, a tool the model asked for anyway is kept so a promised search can be run.
      const requestedTools =
        this.resolveNativeToolCatalog(base.provider, dialect, executionOptions) === undefined
          ? requestedToolsOf(result.toolCalls)
          : [];
      return this.buildExecutorResponse(
        base,
        result,
        { toolCalls, requestedTools },
        usedFallback,
        executionOptions,
      );
    } catch (error: unknown) {
      // Stop aborts the transport, which surfaces as an ordinary provider error
      // ("connect failed - This operation was aborted"). Left as-is the chain
      // reads it as this candidate failing and falls through to the next
      // provider, which keeps streaming after the user pressed Stop. Answer
      // with the same cancelled response a mid-stream stop produces, so the
      // chain ends, no tokens are billed beyond what was produced (none here),
      // and the turn is stored as cancelled rather than failed.
      if (signal.aborted) {
        return {
          content: '',
          provider: base.provider,
          model: base.model,
          inputTokens: 0,
          outputTokens: 0,
          latencyMs: Date.now() - base.startMs,
          finishReason: 'cancelled',
          usedFallback,
        };
      }
      throw error;
    } finally {
      stop.close();
    }
  }

  // Bug-hunt 2026-05-31, Fix 2 — when the model stopped because it hit the
  // ctx/length cap, leave a loud trail in the logs so an operator can correlate
  // a mid-sentence reply with ctx exhaustion (the FE banner is driven by
  // metadata.truncatedAtContextLimit). A `pause_turn` is the provider pausing a
  // server-tool turn: the reply is not a finished answer and nothing resumes it yet.
  private logUnfinishedStream(
    finishReason: string,
    base: Omit<StreamExecutionInput, 'abortSignal'>,
    outputLength: number,
  ): void {
    if (finishReason === 'length') {
      this.logger.warn(
        `runExecutor: finish_reason=length — likely ctx_size exhausted; provider=${base.provider} model=${base.model} promptTokens=${String(base.promptTokensEstimate)} outputLen=${String(outputLength)}`,
      );
    } else if (finishReason === ANTHROPIC_PAUSED_FINISH_REASON) {
      this.logger.warn(
        `runExecutor: finish_reason=pause_turn — the provider paused the turn, the reply may be incomplete; provider=${base.provider} model=${base.model} outputLen=${String(outputLength)}`,
      );
    }
  }

  /** No text, not stopped, and no tool to run or web search to continue with. */
  private isEmptyReply(
    result: StreamExecutionResult,
    toolCalls: readonly NormalizedToolCall[],
    requestedTools: readonly RequestedTool[],
  ): boolean {
    return (
      result.content.trim().length === 0 &&
      !result.cancelled &&
      toolCalls.length === 0 &&
      !requestedTools.some((tool) => isSearchToolName(tool.name))
    );
  }

  private buildExecutorResponse(
    base: Omit<StreamExecutionInput, 'abortSignal'>,
    result: StreamExecutionResult,
    {
      toolCalls,
      requestedTools,
    }: { toolCalls: readonly NormalizedToolCall[]; requestedTools: readonly RequestedTool[] },
    usedFallback: boolean,
    executionOptions: ExecutionOptions | undefined,
  ): LlmResponse {
    // A tool-call turn streams NO content — the model is requesting a tool,
    // not answering. This is the streaming twin of the buffered
    // CLOUD_PROVIDER_EMPTY_RESPONSE trap: without the tool-call check, every
    // successful streamed tool call would terminate the run as an empty
    // response. A web tool asked for with no catalog is the same: the turn
    // continues with that search (ADR-227), it is not a failed model.
    if (this.isEmptyReply(result, toolCalls, requestedTools)) {
      const empty = new BusinessException(
        `Provider ${base.provider} returned no content`,
        'STREAM_EMPTY_RESPONSE',
      );
      this.thinkingOfFailedStreams.set(empty, {
        provider: base.provider,
        model: base.model,
        inputTokens: result.inputTokens,
        unreportedOutputTokens: result.unreportedOutputTokens,
      });
      throw empty;
    }
    const finishReason = result.cancelled ? 'cancelled' : (result.finishReason ?? 'stop');
    this.logUnfinishedStream(finishReason, base, result.content.length);
    return {
      content: result.content,
      provider: base.provider,
      model: base.model,
      // A Stop ends the stream before the provider's usage frame, so a
      // cancelled run is billed on the prompt estimate and the characters that
      // were actually streamed (capped by the hold at settlement), never on 0.
      inputTokens: result.cancelled
        ? (result.inputTokens ?? base.promptTokensEstimate)
        : result.inputTokens,
      outputTokens: result.outputTokens ?? estimateTokensFromText(result.content),
      // Absent stays absent. `settlePaygHold` defaults each to 0, which is
      // the right reading of "the provider told us nothing"; writing 0 here
      // would instead claim we measured a zero.
      ...(result.cachedPromptTokens === undefined
        ? {}
        : { cachedPromptTokens: result.cachedPromptTokens }),
      ...(result.cacheCreationPromptTokens === undefined
        ? {}
        : { cacheCreationPromptTokens: result.cacheCreationPromptTokens }),
      ...(result.reasoningTokens === undefined ? {} : { reasoningTokens: result.reasoningTokens }),
      ...(result.unreportedOutputTokens === undefined
        ? {}
        : { unreportedOutputTokens: result.unreportedOutputTokens }),
      ...audioUsageOf(result),
      latencyMs: Date.now() - base.startMs,
      finishReason,
      usedFallback,
      // Carried so it can be persisted. Empty for a model that emits none,
      // and omitted entirely rather than stored as an empty string.
      ...(result.reasoning.trim().length > 0 ? { reasoning: result.reasoning } : {}),
      ...(toolCalls.length > 0
        ? {
            toolCalls,
            finishedForTools: finishReason === OPENAI_TOOL_CALLS_FINISH_REASON,
          }
        : {}),
      ...(requestedTools.length > 0 ? { requestedTools } : {}),
      ...this.buildSpeedReport(base, result, executionOptions),
    };
  }

  private buildStreamingChatBody(
    provider: string,
    model: string,
    context: AssembledContext,
    threadSettings: ThreadSettings | undefined,
    executionOptions: ExecutionOptions | undefined,
  ): OpenAiChatRequest {
    const body = this.buildChatRequestBody(
      provider,
      model,
      context,
      threadSettings,
      executionOptions,
    );
    // Bug-hunt 2026-05-31, Fix 3 — when neither the caller nor the thread
    // pinned a max_tokens, compute a safe default from the resident
    // ctx size minus the prompt estimate minus a safety margin. This
    // bounds runaway generation AND lets `finish_reason: 'length'`
    // signal "we hit OUR cap" rather than "we hit the runtime's
    // ctx ceiling" (which is silent and mid-sentence).
    //
    // Bug-hunt 2026-05-31, Fix 4 — the ctx baseline is now provider-aware
    // (local-ollama → 4_096, all others → 32_768) so CPU local-ollama
    // models don't time out trying to produce ~31_500 tokens.
    // `??=` on max_tokens alone put the rejected field back on models whose cap
    // had just been written to max_completion_tokens — so the check is "is any
    // cap set", not "is max_tokens set".
    if (body.max_tokens === undefined && body.max_completion_tokens === undefined) {
      this.setOutputCap(
        body,
        model,
        computeDefaultMaxTokensForProvider(provider, this.estimatePromptTokens(context)),
        'buildStreamingChatBody',
      );
    }
    if (body.tools !== undefined) {
      this.logger.debug(
        `buildStreamingChatBody: streaming with ${String(body.tools.length)} native tool(s) — ProviderStreamReader merges tool_call deltas by index`,
      );
    }
    return {
      ...body,
      stream: true,
      stream_options: { include_usage: true },
    };
  }

  private estimatePromptTokens(context: AssembledContext): number {
    // Native audio and video are prompt tokens the text estimate cannot see;
    // the hold is sized to cover them, and the charge is still the provider's
    // measured usage.
    return (
      estimateTokensFromText(this.contextAssembly.buildPromptString(context)) +
      nativeMediaTokenEstimate(context)
    );
  }

  private async maybeEscalateFastPath(
    response: LlmResponse,
    candidate: { provider: string; model: string },
    context: AssembledContext,
    payload: MessageRoutedData,
    executionOptions: ExecutionOptions,
    threadSettings: ThreadSettings | undefined,
    startTime: number,
    candidateIndex: number,
  ): Promise<{ response: LlmResponse; escalated: boolean }> {
    if (
      !executionOptions.fastPathEnabled ||
      this.isGenerationResponse(response) ||
      !(
        this.shouldEscalateFastPathResponse(response.content) ||
        // A reasoning model spends the 512-token fast-path cap thinking and
        // stops mid-sentence ("finish_reason=length" after 65 characters,
        // production 2026-09-19). A cut-off answer is the weakest answer.
        response.finishReason === 'length'
      )
    ) {
      return { response, escalated: false };
    }
    this.logger.debug(
      `execute: escalating fast path to full path for message ${payload.messageId}`,
    );
    const escalatedExecutionOptions: ExecutionOptions = {
      fastPathEnabled: false,
      maxOutputTokens: this.resolveMaxOutputTokens(
        payload.routingMode,
        threadSettings,
        false,
        payload.selectedModel,
      ),
      applyShortResponseConstraint: false,
    };
    const escalated = await this.callProvider(
      candidate.provider,
      candidate.model,
      context,
      startTime,
      candidateIndex > 0,
      threadSettings,
      payload.routingMode,
      escalatedExecutionOptions,
    );
    // Stopped while escalating: the answer the user already has stays, marked as stopped.
    return escalated.finishReason === 'cancelled'
      ? { response: { ...response, finishReason: 'cancelled' }, escalated: false }
      : { response: escalated, escalated: true };
  }

  private evaluateQuality(args: {
    response: LlmResponse;
    finalProviderResponse: LlmResponse;
    candidate: { provider: string; model: string };
    candidates: Array<{ provider: string; model: string }>;
    candidateIndex: number;
    payload: MessageRoutedData;
    context: AssembledContext;
    executionOptions: ExecutionOptions;
    threadSettings: ThreadSettings | undefined;
    userPrompt: string;
    reRouteAttempt: number;
    reRouteReasons: string[];
  }): { kind: 'reRoute'; reasons: string[] } | { kind: 'pass'; response: LlmResponse } {
    if (args.executionOptions.fastPathEnabled) {
      return { kind: 'pass', response: args.finalProviderResponse };
    }
    const recentAssistantContents = args.context.threadMessages
      .filter((message) => message.role === 'ASSISTANT')
      .slice(-3)
      .map((message) => message.content);
    const qualityResult = this.qualityCheckManager.checkResponseQuality(
      args.response.content,
      args.userPrompt,
      args.threadSettings,
      recentAssistantContents,
    );
    const reRouteDecision = this.qualityCheckManager.shouldReRoute(
      qualityResult,
      args.reRouteAttempt,
      args.threadSettings,
    );

    // A picked model is never swapped for a weak-but-successful answer: its
    // substitutes stand in for provider FAILURES only.
    if (
      reRouteDecision.shouldReRoute &&
      !isPickedModelTurn(args.payload) &&
      args.candidateIndex < args.candidates.length - 1
    ) {
      const nextCandidate = args.candidates.at(args.candidateIndex + 1);
      this.logger.warn(
        `Weak response detected from ${args.candidate.provider}/${args.candidate.model} (score: ${String(qualityResult.score.toFixed(2))}). Reasons: ${qualityResult.reasons.join(', ')}. Escalating to ${nextCandidate?.provider ?? 'next'}/${nextCandidate?.model ?? 'next'}.`,
      );
      this.chatStreamService.emitFallbackAttempt(args.payload.threadId, {
        failedProvider: args.candidate.provider,
        failedModel: args.candidate.model,
        error: `Weak response (score: ${String(qualityResult.score.toFixed(2))}): ${qualityResult.reasons.join(', ')}`,
        attempt: args.reRouteAttempt + 1,
        totalCandidates: args.candidates.length,
        nextProvider: nextCandidate?.provider,
        nextModel: nextCandidate?.model,
      });
      return { kind: 'reRoute', reasons: qualityResult.reasons };
    }

    return args.reRouteAttempt > 0
      ? {
          kind: 'pass',
          response: this.addReRouteMetadata(
            args.response,
            args.payload,
            qualityResult.score,
            args.reRouteAttempt,
            args.reRouteReasons,
          ),
        }
      : { kind: 'pass', response: args.finalProviderResponse };
  }

  private async finalizeWithJudge(
    finalResponse: LlmResponse,
    context: AssembledContext,
    payload: MessageRoutedData,
    threadSettings: ThreadSettings | undefined,
    executionOptions: ExecutionOptions,
    fastPathEscalated: boolean,
  ): Promise<{ kind: 'success'; response: LlmResponse }> {
    const judgeResult = await this.runJudgeRefereePipeline(
      finalResponse,
      context,
      payload,
      threadSettings,
      executionOptions.fastPathEnabled,
    );
    if (judgeResult) {
      const judgedResponse =
        judgeResult.escalatedResponse ?? judgeResult.revisedResponse ?? finalResponse;
      return {
        kind: 'success',
        response: {
          ...judgedResponse,
          // The judge grades or rewrites the TEXT; the media the answer made stays on the message.
          ...mediaGenerationsField(finalResponse),
          judgeRefereeMetadata: this.judgeRefereeManager.buildMetadata(judgeResult),
          ...this.buildExecutionMetadata(executionOptions, fastPathEscalated),
        },
      };
    }
    return {
      kind: 'success',
      response: {
        ...finalResponse,
        ...this.buildExecutionMetadata(executionOptions, fastPathEscalated),
      },
    };
  }

  private buildExecutionMetadata(
    executionOptions: ExecutionOptions,
    fastPathEscalated: boolean,
  ): ExecutionMetadata {
    let executionPath: ExecutionMetadata['executionPath'] = 'standard';
    if (fastPathEscalated) {
      executionPath = 'fast_escalated';
    } else if (executionOptions.fastPathEnabled) {
      executionPath = 'fast';
    }
    return {
      fastPathUsed: executionOptions.fastPathEnabled,
      fastPathEscalated,
      executionPath,
      targetLatencyMs: executionOptions.fastPathEnabled
        ? FAST_PATH_TARGET_LATENCY_MS
        : STANDARD_TARGET_LATENCY_MS,
    };
  }

  /**
   * The error a caller should see when every candidate failed.
   *
   * A specific failure is worth keeping: a manual model selection has no
   * fallback, and "request failed with status 401" tells the user exactly what
   * to fix, where a generic chain message would not. What must NOT survive is
   * the vendor's own response body — a credit-exhausted Gemini put raw JSON
   * with a billing URL into the chat transcript as though the assistant had
   * said it. So the original error is preserved unless its message is itself a
   * provider payload, which is precisely the leak.
   *
   * A provider payload is not automatically discarded, though: common
   * OpenAI-compatible envelopes (`{"error":{"message":"..."}}}`, the shape
   * Groq and most other presets use) carry a plain English sentence that is
   * already safe to show — `extractSafeProviderErrorMessage` pulls it out
   * (refusing anything with a URL) and it replaces the generic chain text.
   */
  private buildChainFailureError(lastError: unknown, attempts: AttemptRecord[]): unknown {
    if (lastError === undefined || lastError === null) {
      return new BusinessException(
        this.describeChainFailure(attempts, lastError),
        'LLM_EXECUTION_FAILED',
      );
    }
    const message = lastError instanceof Error ? lastError.message : String(lastError);
    // A URL anywhere in the message is treated exactly like a provider
    // payload: the chain's own sentence replaces it. Every provider hop now
    // classifies its failure (`toProviderHttpFailure`), so this is the last
    // line, for an error text nobody classified — a truncated body is not
    // parseable JSON, and that is how the OpenRouter key URL got through.
    return isProviderErrorResponse(message) || carriesUrl(message)
      ? new BusinessException(
          this.describeChainFailure(attempts, lastError, message),
          'LLM_EXECUTION_FAILED',
        )
      : lastError;
  }

  /**
   * A user-facing summary of an exhausted fallback chain.
   *
   * Names which providers were tried, because "all providers failed" with a
   * one-provider chain and with a six-provider chain are very different
   * situations and the difference is what the operator needs. Vendor text is
   * excluded by default — it is unbounded and has carried billing URLs and
   * account identifiers — except for the one safe sentence
   * `extractSafeProviderErrorMessage` can pull out of a recognized envelope.
   *
   * A single manually-selected model has no fallback chain to describe, so
   * "every available provider failed" reads oddly for it; that case gets its
   * own wording, with the safe provider message appended when there is one.
   */
  private describeChainFailure(
    attempts: AttemptRecord[],
    lastError: unknown,
    rawMessage?: string,
  ): string {
    const tried = attempts
      .map((attempt) => `${attempt.provider}/${attempt.model}`)
      .filter((label, index, all) => all.indexOf(label) === index);
    const safeMessage = extractSafeProviderErrorMessage(rawMessage);
    if (tried.length === 0) {
      return lastError instanceof BusinessException
        ? lastError.message
        : 'No AI provider could be reached. Please try again shortly.';
    }
    if (tried.length === 1) {
      return safeMessage === undefined
        ? `${tried[0]} failed to respond. Please try again shortly.`
        : `${tried[0]} failed to respond: ${safeMessage}`;
    }
    return `Every available AI provider failed to respond (tried ${tried.join(', ')}). Please try again shortly.`;
  }

  private emitCandidateFailure(
    error: unknown,
    candidate: { provider: string; model: string },
    candidateIndex: number,
    candidates: Array<{ provider: string; model: string }>,
    payload: MessageRoutedData,
  ): void {
    const rawMsg = error instanceof Error ? error.message : 'Unknown error';
    // The fallback-attempt event reaches the browser, and the log line a log
    // store three services can read — neither may carry a provider URL.
    const errorMsg = sanitizeUserFacingErrorMessage(rawMsg, PROVIDER_REQUEST_FAILED_MESSAGE);
    this.logger.warn(
      `Provider ${candidate.provider}/${candidate.model} failed (attempt ${String(candidateIndex + 1)}/${String(candidates.length)}): ${redactProviderText(rawMsg)}`,
    );
    const nextCandidate = candidates.at(candidateIndex + 1);
    this.chatStreamService.emitFallbackAttempt(payload.threadId, {
      failedProvider: candidate.provider,
      failedModel: candidate.model,
      error: errorMsg,
      attempt: candidateIndex + 1,
      totalCandidates: candidates.length,
      nextProvider: nextCandidate?.provider,
      nextModel: nextCandidate?.model,
    });
  }

  private failExecution(lastError: unknown, attempts: AttemptRecord[]): never {
    const finalError = this.buildChainFailureError(lastError, attempts);
    // Phase 5 — surface the per-attempt log on the error so callers
    // (chat-messages.service / SSE listeners) can render the developer
    // drawer even on full chain exhaustion.
    if (finalError instanceof BusinessException && attempts.length > 0) {
      (finalError as BusinessException & { attempts?: AttemptRecord[] }).attempts = attempts;
    }
    throw finalError;
  }

  private buildCandidateChain(
    payload: MessageRoutedData,
    routingMode: string,
  ): Array<{ provider: string; model: string }> {
    const candidates: Array<{ provider: string; model: string }> = [
      { provider: payload.selectedProvider, model: payload.selectedModel },
    ];

    // A picked model: the pick, then at most two substitutes routing-service
    // ranked for it (same provider first, never a silent pricier one).
    if (routingMode === 'MANUAL_MODEL') {
      return pickedModelCandidateChain(payload).map(({ provider, model }) => ({ provider, model }));
    }

    // Use the full fallback chain from the routing service when available
    if (payload.fallbackChain && payload.fallbackChain.length > 0) {
      for (const entry of payload.fallbackChain) {
        if (!candidates.some((c) => c.provider === entry.provider && c.model === entry.model)) {
          candidates.push({ provider: entry.provider, model: entry.model });
        }
      }
    } else if (payload.fallbackProvider && payload.fallbackModel) {
      candidates.push({ provider: payload.fallbackProvider, model: payload.fallbackModel });
    }

    // Never add cloud providers for privacy-sensitive routing modes
    if (LOCAL_ONLY_ROUTING_MODES.has(routingMode)) {
      this.logger.debug(
        `buildCandidateChain: skipping cloud providers — routingMode=${routingMode}`,
      );
      return candidates;
    }

    return candidates;
  }

  private extractUserPrompt(context: AssembledContext): string {
    return latestUserTurnText(context.threadMessages) ?? '';
  }

  private isGenerationResponse(response: LlmResponse): boolean {
    return (
      response.imageGenerationId !== undefined ||
      response.videoGenerationId !== undefined ||
      response.fileGenerationId !== undefined
    );
  }

  /**
   * Clamps the reply to what the user's daily allowance can still pay for.
   *
   * The entry gate already refuses a request that cannot afford its own prompt.
   * This is the other half: an ADMITTED request must not overrun either. Before
   * this, a user one token from their limit could still receive a 1,600-token
   * essay, and the whole cost landed on the counter afterwards — the overrun
   * was the entire size of the last answer, with no bound on it.
   *
   * Takes the SMALLER of the existing ceiling and the quota ceiling, so a
   * fast-path or thread-level cap is never widened by this.
   */
  private async applyQuotaCeiling(
    userId: string | undefined,
    userPrompt: string,
    options: ExecutionOptions,
  ): Promise<ExecutionOptions> {
    if (userId === undefined) {
      return options;
    }
    const quotaCeiling = await this.accessControlService.resolveOutputCeiling(
      userId,
      estimateTokensFromText(userPrompt),
    );
    if (quotaCeiling === null) {
      return options;
    }
    // `quotaCeiling` is a monthly/daily ALLOWANCE headroom, not a valid
    // per-reply output size — a user with a large plan and a nearly-untouched
    // window can have millions of tokens remaining. Sent straight through as
    // `max_tokens`/`num_predict`, that value exceeded every model's actual
    // output capacity and every provider call failed outright (glm-5.3,
    // kimi-k3: "max_tokens exceeds model's maximum output tokens", 2026-09-23).
    // Bound it by the same HARD ceiling `resolveMaxOutputTokens` already
    // applies to an explicit thread cap, so a big quota can never widen a
    // single reply past what a provider will accept.
    const boundedQuotaCeiling = Math.min(quotaCeiling, HARD_MAX_OUTPUT_TOKENS);
    const existing = options.maxOutputTokens;
    const ceiling =
      existing === undefined ? boundedQuotaCeiling : Math.min(existing, boundedQuotaCeiling);
    if (ceiling !== existing) {
      this.logger.debug(
        `applyQuotaCeiling: capping output to ${String(ceiling)} for the remaining daily allowance`,
      );
    }
    return { ...options, maxOutputTokens: ceiling };
  }

  private resolveExecutionOptions(
    payload: MessageRoutedData,
    userPrompt: string,
    threadSettings?: ThreadSettings,
    crawlRetrieval?: CrawlRetrievalContext,
    hasGroundingMaterial = false,
  ): ExecutionOptions {
    // A turn carrying crawled pages, search results or attached files is never
    // a fast path: that path trims context to 1k tokens and caps the answer at
    // 512, which threw away the evidence the user asked about.
    const fastPathEnabled = !hasGroundingMaterial && this.shouldUseFastPath(payload, userPrompt);
    return {
      fastPathEnabled,
      maxOutputTokens: this.resolveMaxOutputTokens(
        payload.routingMode,
        threadSettings,
        fastPathEnabled,
        payload.selectedModel,
      ),
      applyShortResponseConstraint: fastPathEnabled,
      ...(crawlRetrieval === undefined ? {} : { crawlRetrieval }),
      ...(payload.selectedProvider === FILE_GENERATION_PROVIDER
        ? { fileWriters: fileWriterOptionsFor(payload) }
        : {}),
    };
  }

  private shouldUseFastPath(payload: MessageRoutedData, userPrompt: string): boolean {
    if (payload.routingMode !== 'AUTO') {
      return false;
    }
    if (payload.judgeEnabled === true) {
      return false;
    }
    if (payload.selectedProvider === FILE_GENERATION_PROVIDER) {
      return false;
    }
    if (
      payload.selectedProvider.startsWith(IMAGE_PROVIDER_PREFIX) ||
      payload.selectedProvider.startsWith(VIDEO_PROVIDER_PREFIX)
    ) {
      return false;
    }

    const normalizedPrompt = userPrompt.trim();
    if (!normalizedPrompt) {
      return false;
    }
    if (normalizedPrompt.length > FAST_PATH_MAX_PROMPT_CHARS) {
      return false;
    }

    const newlineCount = (normalizedPrompt.match(/\n/g) ?? []).length;
    if (newlineCount > FAST_PATH_MAX_NEWLINES) {
      return false;
    }

    const wordCount = normalizedPrompt.split(/\s+/).filter(Boolean).length;
    if (wordCount > FAST_PATH_MAX_PROMPT_WORDS) {
      return false;
    }

    return FAST_PATH_COMPLEXITY_PATTERN.test(normalizedPrompt)
      ? false
      : FAST_PATH_OPERATIONAL_PREFIX_PATTERN.test(normalizedPrompt.toLowerCase()) ||
          normalizedPrompt.length <= 80;
  }

  private resolveMaxOutputTokens(
    routingMode: string,
    threadSettings: ThreadSettings | undefined,
    fastPathEnabled: boolean,
    model: string,
  ): number | undefined {
    // Explicit user setting wins, capped at the HARD ceiling so a typo
    // in the UI can't ask the provider for 10M tokens.
    if (threadSettings?.maxTokens !== null && threadSettings?.maxTokens !== undefined) {
      const bounded = Math.min(threadSettings.maxTokens, HARD_MAX_OUTPUT_TOKENS);
      return Math.max(MIN_OUTPUT_TOKENS, bounded);
    }
    // AUTO + fast-path: keep small responses fast for trivial prompts.
    // Default behavior: return `undefined` so we do NOT send a
    // max_tokens / num_predict to the provider. The model picks its
    // own stop token and produces a complete answer. Previously we
    // were always capping to DEFAULT_MAX_OUTPUT_TOKENS / AUTO_MAX
    // which truncated substantive answers mid-word (visible in
    // parallel-compare where every model returned exactly 112 tokens).
    return (routingMode === 'AUTO' || model === 'AUTO') && fastPathEnabled
      ? FAST_PATH_MAX_OUTPUT_TOKENS
      : undefined;
  }

  private hasGroundingMaterial(context: AssembledContext): boolean {
    // An @mentioned plugin is grounding too: the AUTO fast path trims the context and caps the
    // answer, which would drop the tool instructions and leave the model saying the tool is gone.
    return (
      context.researchEvidence.length > 0 ||
      context.researchRequested ||
      context.fileContents.length > 0 ||
      hasPluginRefs(context)
    );
  }

  private shouldEscalateFastPathResponse(content: string): boolean {
    const trimmed = content.trim();
    if (trimmed.length < FAST_PATH_MIN_RESPONSE_CHARS) {
      return true;
    }
    const weakPattern = /(i('?| )don'?t know|not sure|unable to|cannot help|unknown)/i;
    return weakPattern.test(trimmed);
  }

  private buildExecutionContext(
    context: AssembledContext,
    fastPathEnabled: boolean,
  ): AssembledContext {
    if (!fastPathEnabled) {
      return context;
    }

    // The fast path trims workspace citations only, never conversation and never memory: it used to keep TWO
    // memories, so a short "what is the secret I told you?" could not see the secret (owner report 2026-11-28).
    //
    // It used to also do `threadMessages.slice(-6)` and clamp the prompt to
    // 1024 tokens. That inverted the need: a short prompt like "what did we
    // decide about the database?" is exactly the prompt that depends on a long
    // history, and it was the prompt most likely to qualify for the fast path
    // (short, no newlines, no complexity keyword). Conversation is already
    // bounded by the composer's token budget, so there is nothing left here
    // for a message-count rule to protect. Output length is still capped —
    // that is what actually buys the latency. ADR-086.
    return {
      ...context,
      workspaceCitations: context.workspaceCitations.slice(0, FAST_PATH_CONTEXT_MAX_CITATIONS),
    };
  }

  // Phase 6 — SEARCH_FIRST execution. Activated only when the routing
  // decision explicitly selected SEARCH_FIRST. Search-service failures
  // ALWAYS degrade gracefully: returns the original context plus an
  // outcome record explaining why search did not apply.
  private async maybeRunSearchFirst(
    payload: MessageRoutedData,
    executionContext: AssembledContext,
    userPrompt: string,
  ): Promise<{ executionContext: AssembledContext; searchOutcome: SearchFirstOutcome | null }> {
    if (payload.selectedWorkflow !== WORKFLOW_KIND_SEARCH_FIRST) {
      return { executionContext, searchOutcome: null };
    }
    this.logger.log(
      `maybeRunSearchFirst: SEARCH_FIRST workflow active for message ${payload.messageId}`,
    );
    const { context: enriched, outcome } = await this.searchFirstManager.run(
      userPrompt,
      executionContext,
    );
    const watched = await this.withSearchedVideos(
      enriched,
      payload.threadId,
      userPrompt,
      outcome.results.map((result) => result.url),
    );
    return { executionContext: watched, searchOutcome: outcome };
  }

  private applyShortResponseConstraint(prompt: string): string {
    return `${prompt}\n\n${FAST_PATH_RESPONSE_CONSTRAINT}`;
  }

  private async runJudgeRefereePipeline(
    response: LlmResponse,
    context: AssembledContext,
    payload: MessageRoutedData,
    threadSettings?: ThreadSettings,
    fastPathEnabled = false,
  ): Promise<JudgeRefereeResult | null> {
    if (fastPathEnabled && !payload.judgeEnabled) {
      this.logger.debug(
        `runJudgeRefereePipeline: skipped for fast path message ${payload.messageId}`,
      );
      return null;
    }

    const config: JudgeRefereeConfig = {
      enabled: payload.judgeEnabled ?? false,
      criticEnabled: payload.judgeEnabled === true && payload.criticEnabled === true,
      criticModel:
        payload.judgeEnabled === true && payload.criticEnabled === true
          ? (payload.criticModel ?? threadSettings?.criticModel ?? null)
          : null,
      category: payload.detectedCategory,
      routingMode: payload.routingMode,
      // The turn scope also covers a local-only THREAD whose message used another mode.
      isLocalOnly: isLocalOnlyMode(payload.routingMode) || currentLocalOnlyTurn() !== undefined,
    };

    if (!this.judgeRefereeManager.shouldActivate(config)) {
      return null;
    }

    this.logger.log(
      `runJudgeRefereePipeline: activated for ${payload.messageId} category=${config.category ?? 'none'}`,
    );

    return this.judgeRefereeManager.evaluate(response, context, config, payload, threadSettings);
  }

  private addReRouteMetadata(
    response: LlmResponse,
    originalPayload: MessageRoutedData,
    originalScore: number,
    reRouteAttempts: number,
    reRouteReasons: string[],
  ): LlmResponse {
    return {
      ...response,
      reRouted: true,
      originalProvider: originalPayload.selectedProvider,
      originalModel: originalPayload.selectedModel,
      originalScore,
      reRouteAttempts,
      reRouteReasons,
    };
  }

  /**
   * The universal chokepoint. Every buffered model call in this service arrives
   * here, and it is where a hold is placed before the provider is dialled.
   *
   * reserve -> call with `hold.maxOutputTokens` -> finalize, or release on a
   * throw. The affordability clamp is what makes "a user can never exceed their
   * credit" true by construction rather than by reconciliation: the provider is
   * physically unable to produce a response that costs more than the balance.
   */
  async callProvider(
    provider: string,
    model: string,
    laneInput: AssembledContext,
    startTime: number,
    usedFallback: boolean,
    threadSettings?: ThreadSettings,
    routingMode?: string,
    executionOptions?: ExecutionOptions,
    tokenContext?: TokenLedgerContext,
    paygCall?: PaygCallOptions,
  ): Promise<LlmResponse> {
    return this.withGenerationConcurrency(laneInput.userId, () =>
      this.withCallerHold(paygCall, laneInput.callAbortSignal, async () => {
        laneInput.callAbortSignal?.throwIfAborted();
        // Before any hold or dial: a local-only turn reaches no cloud model it does not answer with.
        assertLocalOnlyAllows(provider, model);
        return this.routeProviderCall(
          provider,
          model,
          laneInput,
          startTime,
          usedFallback,
          threadSettings,
          routingMode,
          executionOptions,
          tokenContext,
          paygCall,
        );
      }),
    );
  }

  /** The plugin loop, the media tool loop, or one buffered model call with its single recovery retry. */
  private async routeProviderCall(
    provider: string,
    model: string,
    laneInput: AssembledContext,
    startTime: number,
    usedFallback: boolean,
    threadSettings: ThreadSettings | undefined,
    routingMode: string | undefined,
    executionOptions: ExecutionOptions | undefined,
    tokenContext: TokenLedgerContext | undefined,
    paygCall: PaygCallOptions | undefined,
  ): Promise<LlmResponse> {
    // @mentioned plugins (rule 59): the one place every surface's model call passes.
    // Each tool round re-enters here without `pluginRefs`, as its own metered call.
    if (this.pluginToolLoop !== undefined && hasPluginRefs(laneInput)) {
      return this.pluginToolLoop.run({
        context: laneInput,
        executionOptions,
        threadId: paygCall?.threadId ?? laneInput.pluginTurn?.threadId,
        messageId: laneInput.pluginTurn?.messageId,
        callModel: (round) =>
          this.callProvider(
            provider,
            model,
            round.context,
            startTime,
            usedFallback,
            threadSettings,
            routingMode,
            round.options,
            tokenContext,
            paygForPluginRound(paygCall, round.round),
          ),
      });
    }
    // Media tools (rule 59): a tool-calling chat model may decide to make an image, video or audio.
    // The same chokepoint as plugins, so every surface listed in MEDIA_TOOL_SURFACES behaves alike.
    // Each round re-enters here with `mediaToolsHandled`, as its own metered call.
    if (
      !hasPluginRefs(laneInput) &&
      this.offersMediaTools(laneInput, provider, model, executionOptions)
    ) {
      return this.runMediaToolLoop(
        { provider, model, startTime, usedFallback, threadSettings, routingMode },
        { laneInput, executionOptions, tokenContext, paygCall },
      );
    }
    // Delivery runs once, outside the retry: it can itself be a paid helper
    // call (a vision description), which a credit retry must not repeat.
    const context = await this.withAttachmentDelivery(laneInput, provider, model, executionOptions);
    const attempt = (
      options: ExecutionOptions | undefined,
      call: PaygCallOptions | undefined,
    ): Promise<LlmResponse> =>
      this.callProviderOnce(
        { provider, model, context, startTime, usedFallback, threadSettings, routingMode },
        options,
        tokenContext,
        call,
      );
    return this.withProviderRecovery(
      provider,
      model,
      executionOptions,
      paygCall,
      attempt,
      laneInput.callAbortSignal,
    );
  }

  /**
   * A hold the caller took before the call (a Compare lane's, the vision helper's) is handed to exactly one paid
   * pass, which settles or releases it. Whatever ends the call first (the circuit breaker, a pre-flight refusal,
   * a plan notice, a deadline) gives it back here, at once, instead of leaving it to auth's sweeper.
   */
  private async withCallerHold<T>(
    paygCall: PaygCallOptions | undefined,
    deadline: AbortSignal | undefined,
    work: () => Promise<T>,
  ): Promise<T> {
    try {
      return await work();
    } finally {
      await this.releaseUntakenHold(paygCall?.hold, releaseReasonFor(deadline, 'CANCELLED'));
    }
  }

  private async releaseUntakenHold(
    hold: PaygHold | undefined,
    reason: PaygReleaseReason,
  ): Promise<void> {
    if (hold === undefined || this.takenCallerHolds.has(hold)) {
      return;
    }
    this.takenCallerHolds.add(hold);
    await this.accessControlService.releaseCredit(hold, reason);
  }

  /**
   * Runs one chokepoint attempt and, for the three recoverable refusals, exactly
   * one more (ADR-124, ADR-125):
   *  - credit ("can only afford N")      → retry at 90% of N;
   *  - output limit ("≤ `16384`")        → retry at the stated ceiling, and
   *                                         remember it for the model;
   *  - transient upstream rate limit     → wait briefly, retry once.
   *
   * A provider whose ACCOUNT is out of credit trips the circuit breaker; while
   * it is open the provider is refused here with no hold and no call, so AUTO
   * moves on at once (half-open probe after the window).
   *
   * The retry is a distinct paid call: its own hold under its own request id
   * (rule 37 §15); the failed attempt's hold was already released. No loop: the
   * retry's own failure is thrown as-is.
   */
  private async withProviderRecovery(
    provider: string,
    model: string,
    executionOptions: ExecutionOptions | undefined,
    paygCall: PaygCallOptions | undefined,
    attempt: (
      options: ExecutionOptions | undefined,
      call: PaygCallOptions | undefined,
    ) => Promise<LlmResponse>,
    deadline?: AbortSignal,
  ): Promise<LlmResponse> {
    if (!(await this.providerBreaker.allowsCall(provider))) {
      this.logger.warn(
        `withProviderRecovery: ${provider} skipped — its account is out of credit (breaker open)`,
      );
      throw new ProviderCreditExhaustedException(undefined, true);
    }
    try {
      return await this.trackBreaker(provider, await attempt(executionOptions, paygCall));
    } catch (error: unknown) {
      // We gave up, the provider did not answer: it says nothing about its account, and there is no retry.
      if (isAbortedSignal(deadline)) {
        throw error;
      }
      await this.providerBreaker.recordOutcome(provider, isAccountExhaustion(error));
      if (error instanceof ProviderModelUnavailableException) {
        await this.modelUnavailable?.record(provider, model);
      }
      const plan = providerRetryPlan(error);
      if (plan === undefined) {
        throw error;
      }
      await this.prepareProviderRetry(provider, model, plan);
      const retryOptions =
        plan.ceiling === undefined
          ? executionOptions
          : withOutputCeiling(executionOptions, plan.ceiling);
      try {
        return await this.trackBreaker(
          provider,
          await attempt(retryOptions, retryPaygCall(paygCall)),
        );
      } catch (retryError: unknown) {
        await this.providerBreaker.recordOutcome(provider, isAccountExhaustion(retryError));
        throw retryError;
      }
    }
  }

  private async trackBreaker(provider: string, response: LlmResponse): Promise<LlmResponse> {
    await this.providerBreaker.recordOutcome(provider, false);
    return response;
  }

  /**
   * Before the one retry: remembers a learned output ceiling or a rejected
   * sampling parameter (so the resent body, and every later one, leaves it
   * out), and waits out a rate limit.
   */
  private async prepareProviderRetry(
    provider: string,
    model: string,
    plan: ProviderRetryPlan,
  ): Promise<void> {
    this.logger.warn(
      `withProviderRecovery: ${provider}/${model} ${plan.reason} — retrying once${plan.ceiling === undefined ? '' : ` with an output cap of ${String(plan.ceiling)}`}`,
    );
    if (plan.learnedMaxOutputTokens !== undefined) {
      await this.modelOutputLimits?.record(provider, model, plan.learnedMaxOutputTokens);
    }
    if (plan.dropSamplingParameter !== undefined) {
      this.samplingSupport.record(model, plan.dropSamplingParameter);
    }
    if (plan.delayMs !== undefined) {
      await delay(plan.delayMs);
    }
  }

  /**
   * Pre-flight clamps, in order: the model's known output ceiling (catalog or
   * learned, ADR-125), then what the provider key can afford (ADR-124).
   */
  private async applyProviderLimits(
    provider: string,
    model: string,
    context: AssembledContext,
    executionOptions: ExecutionOptions | undefined,
  ): Promise<ExecutionOptions | undefined> {
    const clamped = await this.applyModelOutputLimit(provider, model, context, executionOptions);
    const fitted = this.applyWindowFit(provider, model, context, clamped);
    return this.applyProviderCreditCap(provider, model, context, fitted);
  }

  /** Never asks for more output than the model's shared window leaves after the prompt. */
  private applyWindowFit(
    provider: string,
    model: string,
    context: AssembledContext,
    executionOptions: ExecutionOptions | undefined,
  ): ExecutionOptions | undefined {
    const requested = this.paygRequestedMaxOutputTokens(provider, context, executionOptions);
    const fit = computeWindowFitMaxTokens(
      knownContextWindow(provider, model),
      this.estimatePromptTokens(context),
      requested,
    );
    if (fit === undefined) {
      return executionOptions;
    }
    this.logger.log(
      `applyWindowFit: ${provider}/${model} output cap ${String(requested)} -> ${String(fit)} (context window)`,
    );
    return withOutputCeiling(executionOptions, fit);
  }

  /** Never sends a model more `max_tokens` than it is known to accept. */
  private async applyModelOutputLimit(
    provider: string,
    model: string,
    context: AssembledContext,
    executionOptions: ExecutionOptions | undefined,
  ): Promise<ExecutionOptions | undefined> {
    const known = await this.modelOutputLimits?.find(provider, model);
    if (known === undefined) {
      return executionOptions;
    }
    const requested = this.paygRequestedMaxOutputTokens(provider, context, executionOptions);
    if (known >= requested) {
      return executionOptions;
    }
    this.logger.log(
      `applyModelOutputLimit: ${provider}/${model} output cap ${String(requested)} -> ${String(known)} (model ceiling)`,
    );
    return withOutputCeiling(executionOptions, known);
  }

  /**
   * Pre-flight: lowers the output cap to what the provider KEY can pay for
   * (OpenRouter pre-authorizes `max_tokens × price` and refuses with a 402).
   *
   * Runs before the PAYG hold so the user's reservation is sized to the cap
   * actually sent. The final ceiling is the smallest of every cap in the chain:
   * thread / fast-path / quota (`applyQuotaCeiling`), the hosted default, the
   * PAYG hold, and this. A key that cannot pay for a minimal answer is refused
   * here with PROVIDER_CREDIT_EXHAUSTED — no hold, no provider call — and the
   * fallback chain moves on (a 503, not the user's 402). An unknown balance or
   * price sends no cap; the reactive retry covers what this cannot see.
   */
  private async applyProviderCreditCap(
    provider: string,
    model: string,
    context: AssembledContext,
    executionOptions: ExecutionOptions | undefined,
  ): Promise<ExecutionOptions | undefined> {
    const affordable = await this.providerCreditHeadroom.affordableOutputTokens(
      provider,
      model,
      this.estimatePromptTokens(context),
    );
    if (affordable === undefined) {
      return executionOptions;
    }
    if (affordable < PROVIDER_CREDIT_MIN_OUTPUT_TOKENS) {
      this.logger.warn(
        `applyProviderCreditCap: ${provider}/${model} key cannot pay for a minimal answer — refused before the call`,
      );
      throw new ProviderCreditExhaustedException(undefined);
    }
    const requested = this.paygRequestedMaxOutputTokens(provider, context, executionOptions);
    if (affordable >= requested) {
      return executionOptions;
    }
    this.logger.log(
      `applyProviderCreditCap: ${provider}/${model} output cap ${String(requested)} -> ${String(affordable)} to fit the provider key's credit`,
    );
    return withOutputCeiling(executionOptions, affordable);
  }

  /** One reserve → dispatch → settle pass of the buffered chokepoint. */
  private async callProviderOnce(
    call: ChokepointCall,
    requestedOptions: ExecutionOptions | undefined,
    tokenContext: TokenLedgerContext | undefined,
    paygCall: PaygCallOptions | undefined,
  ): Promise<LlmResponse> {
    const { provider, model, context } = call;
    const limitedOptions = await this.applyPromptCaching(
      provider,
      model,
      await this.applyProviderLimits(provider, model, context, requestedOptions),
      paygCall,
    );
    const ledgerContext = tokenContext ?? TokenLedgerContext.CHAT;
    const lab = await this.admitIfLabCall(provider, model, context, ledgerContext, paygCall, {
      requested: limitedOptions,
    });
    const executionOptions = this.withLabCeiling(lab, provider, context, limitedOptions);
    try {
      return await this.reserveDispatchSettle(call, executionOptions, ledgerContext, paygCall, lab);
    } finally {
      // A call that never produced usage frees its quota and run hold (no-op once settled).
      lab?.settle(0);
    }
  }

  /** The paid part of one buffered pass: hold, provider call, usage record and settlement. */
  private async reserveDispatchSettle(
    call: ChokepointCall,
    executionOptions: ExecutionOptions | undefined,
    ledgerContext: TokenLedgerContext,
    paygCall: PaygCallOptions | undefined,
    lab: LabCallAdmission | undefined,
  ): Promise<LlmResponse> {
    const { provider, model, context } = call;
    const requestedMax = this.paygRequestedMaxOutputTokens(provider, context, executionOptions);
    // Timed out while the call was being prepared: no hold and no provider request.
    context.callAbortSignal?.throwIfAborted();
    const webStop = isRuntimeAgentCall(paygCall)
      ? undefined
      : this.openBufferedStop(call, paygCall);
    let hold: PaygHold;
    let response: LlmResponse;
    try {
      // Stopped before this call (an earlier round of the same answer): no hold and no request.
      if (webStop?.stopped() === true) {
        return { ...this.cancelledCall(call, false), tokenContext: ledgerContext };
      }
      ({ hold, response } = await this.holdAndDispatch(
        { call, executionOptions, ledgerContext, paygCall, lab, requestedMax },
        webStop,
      ));
    } finally {
      if (webStop !== undefined) {
        this.closeBufferedStop(webStop, call, paygCall);
      }
    }
    // Feature 2 - tag the produced usage with the call context (CHAT default).
    // Image / file generation responses carry no token usage so we leave them
    // untagged to keep them out of the token ledger.
    if (this.isGenerationResponse(response)) {
      return response;
    }
    const tagged: LlmResponse = {
      ...response,
      tokenContext: ledgerContext,
      ...(hold.clamped ? { paygClamped: true } : {}),
      ...this.fileDeliveryPart(context, provider, model),
    };
    const { settledCost, recorded } = await this.settlePaygHold(
      hold,
      tagged,
      context.userId,
      paygCall?.threadId,
    );
    this.settleLabCall(lab, tagged, recorded);
    // The next turn of an agent run may be served by another replica, which has
    // no in-flight claim of this call: its gate must find the tokens counted.
    if (isRuntimeAgentCall(paygCall)) {
      await recorded;
    }
    // F108: the cost rides on the response only when auth-service named the
    // user PAYG. Absent otherwise, so a subscriber's response is byte-identical
    // to what it was before this existed.
    return settledCost === undefined ? tagged : { ...tagged, settledCostMicroUsd: settledCost };
  }

  /** The thread whose Stop key a call answers to: the hold's, else the plugin turn's, else the history's. */
  private stopThreadOf(
    context: AssembledContext,
    paygCall: PaygCallOptions | undefined,
  ): string | undefined {
    // A judge or revision turn adds messages that carry no thread, so the last one that does names it.
    const fromHistory = [...context.threadMessages]
      .reverse()
      .find((message) => ((message.threadId as string | undefined) ?? '').length > 0)?.threadId;
    return paygCall?.threadId ?? context.pluginTurn?.threadId ?? fromHistory;
  }

  /**
   * The web Stop of one buffered call, whichever provider answers it. Undefined for media and file generation,
   * which their own services stop, and for a call with no thread.
   */
  private openBufferedStop(
    call: ChokepointCall,
    paygCall: PaygCallOptions | undefined,
  ): OllamaStop | undefined {
    const cancellation = this.streamCancellation;
    if (cancellation === undefined || isPaygDelegatedProvider(call.provider)) {
      return undefined;
    }
    const threadId = this.stopThreadOf(call.context, paygCall);
    return threadId === undefined
      ? undefined
      : openCallStop(
          cancellation,
          threadId,
          call.context.userStopSignal,
          !isOllamaTransport(call.provider),
        );
  }

  /**
   * Closes a buffered call's Stop. A vision helper runs before the answer it serves: when it took the thread's key
   * itself and was stopped, the Stop is handed on so that answer starts stopped too (`carryStop`).
   */
  private closeBufferedStop(
    stop: OllamaStop,
    call: ChokepointCall,
    paygCall: PaygCallOptions | undefined,
  ): void {
    const threadId = this.stopThreadOf(call.context, paygCall);
    if (
      call.context.visionHelperCall === true &&
      stop.owned &&
      stop.stopped() &&
      threadId !== undefined
    ) {
      this.streamCancellation?.carryStop(threadId);
    }
    stop.close();
  }

  /** The context one buffered pass is dispatched with: its abort signal, and whether the model got the request. */
  private dispatchContextFor(
    context: AssembledContext,
    agentCall: boolean,
    webStop: OllamaStop | undefined,
    markReached: () => void,
  ): AssembledContext {
    if (webStop === undefined) {
      return agentCall ? { ...context, onProviderDispatch: markReached } : context;
    }
    return {
      ...context,
      callAbortSignal: withCallerAbort(webStop.signal, context.callAbortSignal),
      onProviderDispatch: markReached,
    };
  }

  /**
   * Holds the thread's Stop key across a whole buffered answer (plugin rounds, the crawled-page loop), so a Stop
   * that arrives between two model calls is not lost.
   */
  private async underTurnStop<T>(
    provider: string,
    context: AssembledContext,
    threadId: string,
    work: (context: AssembledContext) => Promise<T>,
  ): Promise<T> {
    const cancellation = this.streamCancellation;
    if (cancellation === undefined || isPaygDelegatedProvider(provider)) {
      return work(context);
    }
    const stop = openCallStop(
      cancellation,
      threadId,
      context.userStopSignal,
      !isOllamaTransport(provider),
    );
    try {
      return await work({ ...context, userStopSignal: stop.signal });
    } finally {
      stop.close();
    }
  }

  /**
   * Takes the hold and sends the request. A web Stop on an Ollama call comes back as a cancelled answer, so the caller
   * settles its hold like any other; every other failure settles or releases the hold here and throws.
   */
  private async holdAndDispatch(
    pass: HeldDispatchRequest,
    webStop: OllamaStop | undefined,
  ): Promise<HeldDispatchResult> {
    const { call, executionOptions, ledgerContext, paygCall, requestedMax } = pass;
    const { provider, model, context, startTime, usedFallback, threadSettings, routingMode } = call;
    let reachedProvider = false;
    const hold = await this.reservePaygHold({
      provider,
      model,
      context,
      ledgerContext,
      requestedMax,
      paygCall,
      executionOptions,
    });
    try {
      const response = await this.dispatchProvider(
        provider,
        model,
        this.dispatchContextFor(context, isRuntimeAgentCall(paygCall), webStop, () => {
          reachedProvider = true;
        }),
        startTime,
        usedFallback,
        threadSettings,
        routingMode,
        this.applyPaygCeiling(hold, requestedMax, executionOptions),
      );
      return { hold, response };
    } catch (error: unknown) {
      return webStop?.stopped() === true && !isAbortedSignal(context.callAbortSignal)
        ? { hold, response: this.cancelledCall(call, reachedProvider) }
        : this.abandonDispatch(pass, hold, reachedProvider, error);
    }
  }

  /** A dispatch that failed: a stopped agent call the model had is billed; any other gives its hold back. */
  private async abandonDispatch(
    pass: HeldDispatchRequest,
    hold: PaygHold,
    reachedProvider: boolean,
    error: unknown,
  ): Promise<never> {
    const { call, ledgerContext, paygCall, lab } = pass;
    const stopped = isRuntimeAgentCall(paygCall) && isUserStopSignal(call.context.callAbortSignal);
    if (stopped && reachedProvider) {
      return this.settleStoppedAgentCall(call, hold, ledgerContext, paygCall, lab);
    }
    // The user got nothing, so the money goes back. Idempotent on the auth
    // side: a double release is a no-op, not a double refund.
    await this.accessControlService.releaseCredit(
      hold,
      stopped ? 'CANCELLED' : releaseReasonFor(call.context.callAbortSignal),
    );
    throw error;
  }

  /**
   * Stop on a coding agent's call that the provider already had: billed by the web Stop's rule for a cancelled run
   * (the prompt estimate plus what reached us, never zero). This transport is buffered, so none of the answer reached
   * us. Settles the hold once, counts the tokens on the quota, then ends the call.
   */
  private async settleStoppedAgentCall(
    call: ChokepointCall,
    hold: PaygHold,
    ledgerContext: TokenLedgerContext,
    paygCall: PaygCallOptions | undefined,
    lab: LabCallAdmission | undefined,
  ): Promise<never> {
    const { provider, model, context, startTime, usedFallback } = call;
    const billed: LlmResponse = {
      content: '',
      provider,
      model,
      inputTokens: this.estimatePromptTokens(context),
      outputTokens: 0,
      latencyMs: Date.now() - startTime,
      finishReason: 'cancelled',
      usedFallback,
      tokenContext: ledgerContext,
    };
    const { settledCost, recorded } = await this.settlePaygHold(
      hold,
      billed,
      context.userId,
      paygCall?.threadId,
    );
    this.settleLabCall(lab, billed, recorded);
    // As on success: the next gate may run on a replica with no claim for this call.
    await recorded;
    throw new RuntimeRunStoppedException(
      settledCost === undefined ? billed : { ...billed, settledCostMicroUsd: settledCost },
    );
  }

  /** Marks a buffered request as leaving for the provider; throws instead when its call is already aborted. */
  private markProviderDispatch(context: AssembledContext, signal: AbortSignal | undefined): void {
    if (context.onProviderDispatch === undefined) {
      return;
    }
    signal?.throwIfAborted();
    context.onProviderDispatch();
  }

  /**
   * A lab's call and a coding agent's call are admitted once more before their hold, through one seam on
   * `AccessControlService`: the token quota counting what is in flight, with the output ceiling it leaves. A lab
   * call (`admitLabCall`) also checks plan, exposure and price of its model and the run's ceilings; an agent call
   * (`admitAgentCall`) runs the gate a web send passes. A refusal gives back a hold the caller already took (a
   * compare lane's). Undefined for chat (gated at its entry), for generation services (they gate and bill
   * themselves) and for a call with nobody to bill (the chokepoint refuses a paid one itself).
   */
  private async admitIfLabCall(
    provider: string,
    model: string,
    context: AssembledContext,
    ledgerContext: TokenLedgerContext,
    paygCall: PaygCallOptions | undefined,
    options: { requested: ExecutionOptions | undefined },
  ): Promise<LabCallAdmission | undefined> {
    const userId: string | undefined = context.userId;
    const agentCall = isRuntimeAgentCall(paygCall);
    if ((!agentCall && !isLabCall(ledgerContext)) || isPaygDelegatedProvider(provider) || !userId) {
      return undefined;
    }
    try {
      if (agentCall) {
        return await this.accessControlService.admitAgentCall({
          userId,
          promptTokens: this.estimatePromptTokens(context),
          requestedMaxOutputTokens: this.paygRequestedMaxOutputTokens(
            provider,
            context,
            options.requested,
          ),
        });
      }
      return await this.accessControlService.admitLabCall({
        userId,
        target: {
          provider,
          model,
          role:
            ledgerContext === TokenLedgerContext.JUDGE ? LabModelRole.JUDGE : LabModelRole.ANSWER,
        },
        helper:
          ledgerContext === TokenLedgerContext.FILE_GENERATION ||
          (paygCall?.surface !== undefined && LAB_HELPER_SURFACES.has(paygCall.surface)),
        promptTokens: this.estimatePromptTokens(context),
        requestedMaxOutputTokens: this.paygRequestedMaxOutputTokens(
          provider,
          context,
          options.requested,
        ),
      });
    } catch (error: unknown) {
      await this.releaseUntakenHold(paygCall?.hold, 'CANCELLED');
      throw error;
    }
  }

  /** The options with the lab admission's output ceiling, only when it is below what would have been asked. */
  private withLabCeiling(
    lab: LabCallAdmission | undefined,
    provider: string,
    context: AssembledContext,
    options: ExecutionOptions | undefined,
  ): ExecutionOptions | undefined {
    return lab === undefined ||
      lab.maxOutputTokens >= this.paygRequestedMaxOutputTokens(provider, context, options)
      ? options
      : withOutputCeiling(options, lab.maxOutputTokens);
  }

  private settleLabCall(
    lab: LabCallAdmission | undefined,
    response: LlmResponse,
    recorded: Promise<void>,
  ): void {
    lab?.settle((response.inputTokens ?? 0) + (response.outputTokens ?? 0), recorded);
  }

  /**
   * The context as THIS lane's model should receive it (ADR-120).
   *
   * Both chokepoints call this, so single chat, each compare lane, the judge
   * and the critic are resolved against their own model's catalog capability —
   * a judge that cannot see never receives the generator's image bytes. Image
   * and file generation are not a model reading the attachments, so they keep
   * the context untouched.
   */
  private async withAttachmentDelivery(
    context: AssembledContext,
    provider: string,
    model: string,
    executionOptions: ExecutionOptions | undefined,
  ): Promise<AssembledContext> {
    if (this.attachmentDelivery === undefined || isGenerationProvider(provider)) {
      return context;
    }
    // A turn carrying a native tool catalog is built as the OpenAI-compatible
    // body even on Gemini (`buildCloudProviderRequestBody`), which carries no
    // audio or video bytes — so the plan must not record NATIVE_AUDIO /
    // NATIVE_VIDEO for it (rule 42 item 14: record == payload).
    const planned = await this.attachmentDelivery.applyToContext(context, provider, model, {
      nativeMediaTransport: !this.hasNativeToolCatalog(executionOptions),
    });
    // A lane that cannot see gets the helper's description of each image
    // instead of only its OCR text (ADR-120 batch 5).
    const described =
      this.visionHelper === undefined
        ? planned
        : await this.visionHelper.upgradeContext(planned, this.invokeVisionHelper);
    // A video this lane does not watch natively gets sampled frames beside its
    // timestamped transcript — images for a seeing lane, the helper's
    // observations for a blind one (multimodal batch 8). Runs after images so
    // the per-turn helper cap is spent on attached images first.
    return this.videoDelivery === undefined
      ? described
      : this.videoDelivery.upgradeContext(described, this.invokeVisionHelper);
  }

  /** `fileDelivery` for the response, from the plan the payload was built from. */
  private fileDeliveryPart(
    context: AssembledContext,
    provider: string,
    model: string,
  ): {
    fileDelivery?: FileDeliveryEntry[];
    helperExecutions?: HelperExecution[];
    videoObservations?: StoredVideoObservations[];
  } {
    const plan = context.attachmentDelivery;
    if (plan?.provider !== provider || plan.model !== model || plan.decisions.length === 0) {
      return {};
    }
    const helperExecutions = plan.helperExecutions ?? [];
    return {
      fileDelivery: deliveryEntriesOf(plan.decisions),
      ...(helperExecutions.length > 0 ? { helperExecutions } : {}),
      ...videoObservationsPart(plan.videoFrames),
    };
  }

  /**
   * Takes one compare lane's hold BEFORE any lane is dialled.
   *
   * Compare is all-or-nothing on purpose. A comparison with three error columns
   * is not a comparison, and the user has still paid for the two lanes that
   * ran. So every lane is reserved up front and the run is refused whole if
   * they do not fit together (edge case E2).
   */
  async reserveCompareLane(args: {
    provider: string;
    model: string;
    context: AssembledContext;
    requestId: string;
  }): Promise<PaygHold> {
    const requestedMax = this.paygRequestedMaxOutputTokens(args.provider, args.context, undefined);
    // The lane's own delivery plan (catalog + plan limits only — no paid
    // helper call), so the hold covers the native audio / video this lane
    // will really be sent. The lane re-uses nothing from it: the chokepoint
    // plans again and the plan is identical for the same lane and transport.
    const planned =
      this.attachmentDelivery === undefined
        ? args.context
        : await this.attachmentDelivery.applyToContext(args.context, args.provider, args.model);
    // Decide caching BEFORE the hold, so a cached lane is held at the cache-write
    // premium. The hold is remembered; only a hold known to cover the premium
    // lets the lane's own call turn caching on (see applyPromptCaching).
    const executionOptions = await this.applyPromptCaching(
      args.provider,
      args.model,
      undefined,
      undefined,
    );
    const hold = await this.reservePaygHold({
      provider: args.provider,
      model: args.model,
      context: planned,
      ledgerContext: TokenLedgerContext.COMPARE,
      requestedMax,
      paygCall: {
        surface: PaygSurface.COMPARE,
        workflow: PAYG_WORKFLOW_COMPARE_LANE,
        requestId: args.requestId,
      },
      ...(executionOptions === undefined ? {} : { executionOptions }),
    });
    if (executionOptions?.anthropicPromptCache === true) {
      this.holdsCoveringCachePremium.add(hold);
    }
    return hold;
  }

  /** Hands a lane's hold straight back when the run as a whole cannot be paid for. */
  async releaseCompareLane(hold: PaygHold): Promise<void> {
    await this.accessControlService.releaseCredit(hold, 'CANCELLED');
  }

  // PAYG credit metering
  //
  // There is no separate "can this user afford it?" pre-check anywhere in this
  // service. The reservation IS the gate: a second gate answers a question that
  // is already stale by the time the provider is dialled, and two gates
  // disagreeing is how a user gets refused under one code and charged under
  // another.

  /**
   * Places the hold that authorizes one provider call.
   *
   * A hold supplied by the caller wins: compare reserves every lane up front so
   * a run that cannot be paid for in full is refused before any provider is
   * called, and re-reserving here would take the money twice.
   */
  private async reservePaygHold(args: {
    provider: string;
    model: string;
    context: AssembledContext;
    ledgerContext: TokenLedgerContext;
    requestedMax: number;
    paygCall: PaygCallOptions | undefined;
    executionOptions?: ExecutionOptions;
  }): Promise<PaygHold> {
    const supplied = this.takeCallerHold(args.paygCall?.hold);
    if (supplied !== undefined) {
      return supplied;
    }
    // image-service and file-generation-service meter their own provider calls.
    // Reserving here as well would debit one generation twice, and the response
    // carries no usage to reconcile the second hold against.
    if (isPaygDelegatedProvider(args.provider)) {
      return paygUnmeteredHold(args.requestedMax);
    }
    // Typed as `string`, but this is the last gate before real money is spent and
    // the value reaches us from assembled context that several callers build by
    // hand. A missing id must take the same unattributable path as an empty one —
    // reading `.length` off `undefined` here would throw INSIDE the chokepoint
    // and fail the whole request rather than decide how to meter it.
    // Widening ASSIGNMENT, not an assertion: `string` assigns freely to
    // `string | undefined`, so the runtime guard below is legal without a cast.
    const userId: string | undefined = args.context.userId;
    // The tool catalog is prompt too, and on the cached native body it is the
    // first thing written to the cache. The text estimate cannot see it.
    const cachedToolTokens = this.cachedToolCatalogTokens(
      args.provider,
      args.executionOptions,
      args.context,
    );
    return userId === undefined || userId.length === 0
      ? this.paygHoldWithoutUser(args.provider, args.requestedMax)
      : this.accessControlService.reserveCredit({
          userId,
          requestId: args.paygCall?.requestId ?? randomUUID(),
          provider: normalizePaygProvider(args.provider),
          model: args.model,
          surface: args.paygCall?.surface ?? paygSurfaceForTokenContext(args.ledgerContext),
          workflow: args.paygCall?.workflow ?? paygWorkflowForTokenContext(args.ledgerContext),
          promptTokens: this.estimatePromptTokens(args.context) + cachedToolTokens,
          cachedPromptTokens: 0,
          // Native audio is held at the model's audio rate when it has one.
          ...(nativeAudioTokenEstimate(args.context) > 0
            ? { audioPromptTokens: nativeAudioTokenEstimate(args.context) }
            : {}),
          // F093: a call that asks Anthropic to cache could be billed the whole
          // prompt as a cache WRITE. Settlement is capped at the hold, so the
          // hold must already cover that premium or it is silently absorbed.
          ...(args.executionOptions?.anthropicPromptCache === true
            ? { cacheWritePromptTokens: this.estimatePromptTokens(args.context) + cachedToolTokens }
            : {}),
          requestedMaxOutputTokens: args.requestedMax,
        });
  }

  /**
   * The caller's hold, once only: a hold an earlier pass settled or released pays for nothing, so a later pass
   * that still carries it (the media loop answering again without tools) takes a new one, or its answer is free.
   */
  private takeCallerHold(hold: PaygHold | undefined): PaygHold | undefined {
    if (hold === undefined || this.takenCallerHolds.has(hold)) {
      return undefined;
    }
    this.takenCallerHolds.add(hold);
    return hold;
  }

  /**
   * Switches a call onto the native Anthropic transport with prompt-cache
   * breakpoints (F093), or leaves it exactly as it was.
   *
   * Runs BEFORE the hold so the reservation is sized for the cache-write
   * premium. Fails safe: any doubt (no policy, an unreadable catalog, a thrown
   * lookup) is "no caching", never a request that errors.
   */
  private async applyPromptCaching(
    provider: string,
    model: string,
    executionOptions: ExecutionOptions | undefined,
    paygCall: PaygCallOptions | undefined,
  ): Promise<ExecutionOptions | undefined> {
    if (this.promptCachePolicy === undefined) {
      return executionOptions;
    }
    try {
      const armed = await this.promptCachePolicy.shouldCache({
        provider,
        model,
        toolsUnavailable:
          this.hasNativeToolCatalog(executionOptions) &&
          this.resolveNativeToolCatalog(
            provider,
            ProviderToolDialect.ANTHROPIC,
            executionOptions,
          ) === undefined,
        // A caller hold sized without the premium would absorb it, so it still
        // blocks caching; a compare lane hold sized WITH it does not. That hold
        // counted no tool catalog, so a call that carries one is not covered.
        holdSuppliedByCaller:
          paygCall?.hold !== undefined &&
          !(
            this.holdsCoveringCachePremium.has(paygCall.hold) &&
            !this.hasNativeToolCatalog(executionOptions)
          ),
      });
      return armed
        ? {
            fastPathEnabled: false,
            applyShortResponseConstraint: false,
            ...executionOptions,
            anthropicPromptCache: true,
          }
        : executionOptions;
    } catch (error: unknown) {
      this.logger.warn(
        `applyPromptCaching: ${provider}/${model} policy lookup failed, running uncached — ${error instanceof Error ? error.message : 'unknown'}`,
      );
      return executionOptions;
    }
  }

  /**
   * What to do when a call reaches the chokepoint with nobody to bill.
   *
   * Fails CLOSED for a paid provider and OPEN for a local one - the same
   * asymmetry the meter itself applies to an auth outage. Waving an
   * unattributable frontier call through is unbounded liability; refusing a
   * model running on the operator's own hardware would take the product down
   * for no gain.
   */
  private paygHoldWithoutUser(provider: string, requestedMax: number): PaygHold {
    if (isPaygExemptProvider(provider)) {
      return paygUnmeteredHold(requestedMax);
    }
    this.logger.error(`reservePaygHold: refusing unattributable paid call to ${provider}`);
    throw new BusinessException(
      recordGet(PAYG_CREDIT_ERROR_MESSAGES, BillingErrorCode.PAYG_PRICING_UNAVAILABLE) ??
        PAYG_CREDIT_FALLBACK_ERROR_MESSAGE,
      BillingErrorCode.PAYG_PRICING_UNAVAILABLE,
      HttpStatus.PAYMENT_REQUIRED,
    );
  }

  /**
   * The ceiling this call would have used had credit not been considered.
   *
   * Mirrors the defensive default the request builders apply, so the number the
   * meter clamps is the number the provider would actually have received.
   */
  private paygRequestedMaxOutputTokens(
    provider: string,
    context: AssembledContext,
    executionOptions: ExecutionOptions | undefined,
  ): number {
    return (
      executionOptions?.maxOutputTokens ??
      computeDefaultMaxTokensForProvider(provider, this.estimatePromptTokens(context))
    );
  }

  /**
   * Sends the provider the ceiling the hold paid for, never the one we asked for.
   *
   * Only rewrites the options when the meter actually took something away. An
   * unmetered hold returns the requested ceiling unchanged, and forcing it into
   * `executionOptions` would start sending an explicit `max_tokens` on paths
   * that deliberately let the model pick its own stop token.
   */
  private applyPaygCeiling(
    hold: PaygHold,
    requestedMax: number,
    executionOptions: ExecutionOptions | undefined,
  ): ExecutionOptions | undefined {
    return hold.maxOutputTokens >= requestedMax
      ? executionOptions
      : {
          fastPathEnabled: false,
          applyShortResponseConstraint: false,
          ...executionOptions,
          maxOutputTokens: hold.maxOutputTokens,
        };
  }

  /**
   * Reconciles the hold against measured usage, THEN records the tokens on the
   * quota, and tells the user if we shortened the answer. The order is what
   * lets the quota record name a hold that already wrote the call's usage row,
   * so auth does not write a second one. The tokens are recorded whatever the
   * credit settlement did.
   *
   * `settledCost` is present when - and only when - the user may be shown it
   * (`paygDisclosableCost`: auth-service named them PAYG). `recorded` resolves
   * when the quota counters have moved.
   */
  private async settlePaygHold(
    hold: PaygHold,
    response: LlmResponse,
    userId: string,
    threadId?: string,
  ): Promise<{ settledCost: number | undefined; recorded: Promise<void> }> {
    let outcome: PaygFinalizeOutcome | undefined;
    let recorded: Promise<void> = Promise.resolve();
    try {
      outcome = await this.finalizePaygHold(hold, response);
    } finally {
      recorded = this.recordChokepointUsage(userId, response, settledHoldIds(hold, outcome));
      this.recordUnbilledThinking(
        userId,
        response,
        response.tokenContext ?? TokenLedgerContext.CHAT,
      );
    }
    this.emitPaygClampedNotice(hold, threadId);
    return { settledCost: this.disclosableCostOf(hold, outcome), recorded };
  }

  /**
   * Gemini's hidden thinking (ADR-267): the provider bills it, no user does. Written to its own
   * record and nowhere else, so no hold, counter, price or invoice can read it. Native
   * `generateContent` already reports thinking inside the completion, so it has none left to record.
   */
  private recordUnbilledThinking(
    userId: string,
    response: UnbilledThinkingSpend,
    context: string,
    answered = true,
  ): void {
    const thinkingTokens = response.unreportedOutputTokens ?? 0;
    if (!userId || response.provider !== GEMINI_PROVIDER || thinkingTokens <= 0) {
      return;
    }
    void this.accessControlService.recordUnbilledThinking({
      userId,
      provider: response.provider,
      model: response.model,
      thinkingTokens,
      promptTokens: response.inputTokens ?? 0,
      context,
      answered,
    });
  }

  /** A stream that failed after the provider reported its usage: thinking only, no answer. */
  private recordFailedStreamThinking(error: unknown, userId: string, context: string): void {
    const spent = error instanceof Error ? this.thinkingOfFailedStreams.get(error) : undefined;
    if (spent !== undefined) {
      this.recordUnbilledThinking(userId, spent, context, false);
    }
  }

  // Unmetered (a local model, an administrator, metering off) never carries a
  // cost, whatever a reply claims: nothing was charged.
  private disclosableCostOf(
    hold: PaygHold,
    outcome: PaygFinalizeOutcome | undefined,
  ): number | undefined {
    return hold.metered ? paygDisclosableCost(outcome) : undefined;
  }

  /** Settles one hold on the usage the provider reported; returns what auth-service answered, if it did. */
  private async finalizePaygHold(
    hold: PaygHold,
    response: LlmResponse,
  ): Promise<PaygFinalizeOutcome | undefined> {
    return this.accessControlService.finalizeCredit(hold, this.paygUsageOf(response), {
      toolCalls: response.toolTranscript?.turns.length ?? response.toolCalls?.length ?? 0,
    });
  }

  /** The usage a provider reported, as a credit hold settles on it. */
  private paygUsageOf(response: LlmResponse): PaygFinalizeUsage {
    return {
      promptTokens: response.inputTokens ?? 0,
      completionTokens: response.outputTokens ?? 0,
      cachedPromptTokens: response.cachedPromptTokens ?? 0,
      // F093: absent unless the provider reported a cache write; sent on the
      // wire only when positive.
      ...(response.cacheCreationPromptTokens === undefined
        ? {}
        : { cacheCreationPromptTokens: response.cacheCreationPromptTokens }),
      ...audioUsageOf(response),
      reasoningTokens: response.reasoningTokens ?? 0,
    };
  }

  /**
   * Tells the user their answer was cut short by their balance, not by the model.
   *
   * A silently shortened reply reads as the model being bad. Named as its own
   * progress stage so the FE can attach an "Add credit" action to it.
   */
  private emitPaygClampedNotice(hold: PaygHold, threadId: string | undefined): void {
    if (!hold.clamped || threadId === undefined) {
      return;
    }
    this.chatStreamService.emitProgressStage(threadId, StreamEventType.PAYG_CREDIT_CLAMPED, {
      label: PAYG_CLAMPED_NOTICE_LABEL,
      description: PAYG_CLAMPED_NOTICE_DESCRIPTION,
      actorType: ProgressActorType.SYSTEM,
      actorName: 'Pay-as-you-go credit',
      stageId: PAYG_CLAMPED_STAGE_ID,
      status: 'completed',
    });
  }

  // Universal token deduction. EVERY model call — normal chat, regenerate,
  // compare (per model), judge (critic/judge/revision), consensus, escalation,
  // repair, verify, best-of-n, cost-ensemble, role-pack, pipeline, decompose —
  // flows through callProvider, so recording here guarantees all modes consume
  // the user's daily quota, not just normal chat. Fail-soft; generation
  // responses are excluded above (no token usage).
  private recordChokepointUsage(
    userId: string,
    response: ChokepointUsage,
    settledReservationIds: readonly string[] = [],
  ): Promise<void> {
    if (!userId) {
      return Promise.resolve();
    }
    return this.accessControlService.recordUsage({
      userId,
      planId: null,
      inputTokens: response.inputTokens ?? 0,
      outputTokens: response.outputTokens ?? 0,
      provider: response.provider,
      model: response.model,
      ...(settledReservationIds.length === 0 ? {} : { settledReservationIds }),
    });
  }

  // Refuses a deployment that is no longer offered. Fails closed: if
  // connector-service cannot answer, the execution does not happen. Cached
  // briefly inside the client so a busy thread does not add a hop per turn.
  private async assertExposedForExecution(provider: string, model: string): Promise<void> {
    // Image and file-generation providers are NOT connector providers, so the
    // connector exposure registry has nothing to say about them and this gate
    // could only ever fail closed on them.
    //
    // It did. `IMAGE_GEMINI/gemini-2.5-flash-image` was asked about a registry
    // that knows `GEMINI/models/gemini-2.5-flash-image` — a different provider
    // AND a different key — so the answer was always "not exposed", and image
    // generation from chat was refused before the image service was contacted.
    //
    // These surfaces are gated by their own service plus the PAYG reservation,
    // which is where a model that ClawAI does not offer is actually stopped.
    if (isGenerationProvider(provider)) {
      return;
    }
    const startedAt = Date.now();
    if (await this.modelExposure.isExposed(provider, model)) {
      this.authorizationMetrics.recordAllowed(Date.now() - startedAt);
      return;
    }
    // Counted apart from the entry gate. A refusal here means a model got past
    // the front door and was still stopped — a routing or fallback path chose
    // it — which is a different thing to investigate than a user asking for a
    // model they are not entitled to.
    this.authorizationMetrics.recordDenied(
      ModelAuthorizationDenialReason.EXECUTION_EXPOSURE,
      Date.now() - startedAt,
    );
    this.logger.warn(`callProvider: refused unexposed model ${provider}/${model}`);
    throw new BusinessException(
      'The selected model is not available',
      'MODEL_NOT_EXPOSED',
      HttpStatus.FORBIDDEN,
    );
  }

  private async dispatchProvider(
    provider: string,
    model: string,
    context: AssembledContext,
    startTime: number,
    usedFallback: boolean,
    threadSettings?: ThreadSettings,
    routingMode?: string,
    executionOptions?: ExecutionOptions,
  ): Promise<LlmResponse> {
    // The last gate before a provider is called, and the only one every
    // execution path shares: manual sends, AUTO, fallback, escalation,
    // consensus and compare all arrive here. Checking exposure at this single
    // point is what stops a model nobody exposed from executing no matter which
    // route reached it — a manual send is refused earlier, but an AUTO decision
    // or a fallback promotion is chosen by the router, not the caller.
    await this.assertExposedForExecution(provider, model);
    this.logger.debug(
      `callProvider: dispatching to provider type — provider=${provider} model=${model} usedFallback=${String(usedFallback)}`,
    );
    const generation = this.dispatchGenerationProvider(
      provider,
      model,
      context,
      startTime,
      usedFallback,
      threadSettings,
      routingMode,
      executionOptions,
    );
    if (generation !== undefined) {
      return generation;
    }
    if (provider === OLLAMA_CONNECTOR_PROVIDER) {
      return this.callCloudProvider(
        provider,
        this.normalizeCloudOllamaModel(model),
        context,
        startTime,
        usedFallback,
        threadSettings,
        executionOptions,
        undefined,
        context.callAbortSignal,
      );
    }
    if (provider === OLLAMA_PROVIDER) {
      return this.callOllama(
        model,
        context,
        startTime,
        usedFallback,
        threadSettings,
        executionOptions,
        context.callAbortSignal,
      );
    }
    if (provider === LLAMACPP_PROVIDER || provider === LLAMACPP_CONNECTOR_PROVIDER) {
      return this.callLlamacpp(
        provider,
        model,
        context,
        startTime,
        usedFallback,
        threadSettings,
        executionOptions,
      );
    }
    this.logger.debug('callProvider: routing to cloud provider');
    return this.callCloudProvider(
      provider,
      model,
      context,
      startTime,
      usedFallback,
      threadSettings,
      executionOptions,
      undefined,
      context.callAbortSignal,
    );
  }

  // The providers that make a file, a video or an image rather than text:
  // each dispatches to its own service. Undefined for every other provider, so
  // the caller carries on to the text lanes.
  private dispatchGenerationProvider(
    provider: string,
    model: string,
    context: AssembledContext,
    startTime: number,
    usedFallback: boolean,
    threadSettings: ThreadSettings | undefined,
    routingMode: string | undefined,
    executionOptions: ExecutionOptions | undefined,
  ): Promise<LlmResponse> | undefined {
    if (provider === FILE_GENERATION_PROVIDER) {
      this.logger.debug('callProvider: routing to file generation service');
      return this.callFileGenerationService(
        context,
        startTime,
        usedFallback,
        threadSettings,
        executionOptions?.fileWriters,
      );
    }
    if (provider.startsWith(VIDEO_PROVIDER_PREFIX) && this.videoGeneration !== undefined) {
      this.logger.debug('callProvider: routing to video generation');
      return this.videoGeneration.generate({
        provider,
        model,
        context,
        startTime,
        usedFallback,
        userId: context.userId,
        isAutoMode: routingMode === 'AUTO',
      });
    }
    if (provider.startsWith(IMAGE_PROVIDER_PREFIX)) {
      this.logger.debug('callProvider: routing to image service');
      return this.callImageService(
        provider,
        model,
        context,
        startTime,
        usedFallback,
        context.userId,
        routingMode === 'AUTO',
      );
    }
    return undefined;
  }

  /**
   * One buffered completion for another service, outside the chat pipeline.
   *
   * `userId` and `surface` are REQUIRED, and that is the whole point of this
   * signature. This method had neither: workspace-service's AI actions,
   * multi-model review, chain drafting and implementation handoff all reach a
   * paid provider through here, and with nobody to bill and no surface to
   * record, every one of them was free and anonymous spend (audit U1, U8-U10,
   * U12). Making them required is a breaking contract change on purpose - an
   * optional user id would have been silently omitted by exactly the callers
   * that most need it.
   *
   * The reply carries `costMicroUsd` for a pay-as-you-go user (and only then),
   * read from the settled outcome - never an estimate.
   */
  async generateOnce(args: InternalGenerateArgs): Promise<InternalGenerateResponse> {
    const prepared = await this.prepareInternalGenerate(args);
    const parsed = await this.postGenerateOnce({
      prepared,
      body: this.buildInternalGenerateBody(prepared, args.thinking, false),
      startTime: Date.now(),
      timeoutMs: AppConfig.get().OLLAMA_GENERATE_TIMEOUT_MS,
    });
    return this.settleInternalGenerate(
      args,
      prepared.hold,
      internalGenerateWithinAnswerBudget(parsed, prepared),
    );
  }

  /**
   * The same completion as `generateOnce`, read from the provider as a stream
   * so the caller can tell a model that is still working from one that is stuck
   * (ADR-175).
   *
   * Reserve, settle and release are exactly `generateOnce`'s: the hold is taken
   * before the provider is dialled, settled against measured usage on success,
   * and released on any failure. What differs is the clock. The provider call is
   * aborted after INTERNAL_GENERATE_IDLE_TIMEOUT_MS of silence (reset by every
   * chunk, thinking included) or INTERNAL_GENERATE_MAX_TOTAL_MS in all, and
   * when the caller's signal aborts. A provider whose connector says it cannot
   * stream falls back to one buffered call under
   * INTERNAL_GENERATE_BUFFERED_MAX_MS and sends no activity at all.
   */
  async generateOnceStream(
    args: InternalGenerateArgs,
    options: InternalGenerateStreamOptions,
  ): Promise<InternalGenerateResponse> {
    const prepared = await this.prepareInternalGenerate(args);
    const startTime = Date.now();
    const response = prepared.streaming
      ? await this.streamGenerateOnce({ prepared, request: args, startTime, options })
      : await this.postGenerateOnce({
          prepared,
          body: this.buildInternalGenerateBody(prepared, args.thinking, false),
          startTime,
          timeoutMs: INTERNAL_GENERATE_BUFFERED_MAX_MS,
          clientSignal: options.signal,
        });
    return this.settleInternalGenerate(
      args,
      prepared.hold,
      internalGenerateWithinAnswerBudget(response, prepared),
    );
  }

  // Surfaces with no model check upstream pass chat's own send gate before any money is held; a quota-only
  // surface passes just the token quota.
  private async assertInternalPlanGate(
    args: InternalGenerateArgs,
    promptTokens: number,
  ): Promise<void> {
    if (INTERNAL_GENERATE_QUOTA_ONLY_SURFACES.includes(args.surface)) {
      await this.accessControlService.assertCanSendMessage(args.userId, { promptTokens });
      return;
    }
    if (!INTERNAL_GENERATE_PLAN_GATED_SURFACES.includes(args.surface)) {
      return;
    }
    if (args.surface === PaygSurface.HIGHLIGHT_MODELS) {
      const pick = {
        provider: args.provider,
        model: args.model,
        promptTokens,
        hasImages: (args.images?.length ?? 0) > 0,
      };
      await (args.platformPaid === true
        ? this.accessControlService.assertCanUsePlatformHighlightPick(args.userId, pick)
        : this.accessControlService.assertCanUseHighlightPick(args.userId, pick));
      return;
    }
    await this.accessControlService.assertCanSendMessage(args.userId, {
      provider: args.provider,
      model: args.model,
      promptTokens,
    });
  }

  /**
   * Resolves the connector, sizes the request and takes the hold.
   *
   * Shared by both endpoints so they cannot disagree about what is reserved:
   * the connector is resolved first (a missing key costs nothing), then the
   * hold, then every later step runs under it.
   */
  private async prepareInternalGenerate(
    args: InternalGenerateArgs,
  ): Promise<PreparedInternalGenerate> {
    const { provider, model, systemPrompt, userPrompt, maxTokens } = args;
    const { baseUrl, apiKey, gatewayHeaders, supportsStreaming } =
      await this.resolveProviderConfig(provider);
    const isOllamaConnector = provider === OLLAMA_CONNECTOR_PROVIDER;
    const promptTextForEstimate = `${systemPrompt}\n${userPrompt}`;
    const images = args.images ?? [];
    const imagePromptTokens = images.length * INTERNAL_GENERATE_IMAGE_PROMPT_TOKENS;
    const promptTokens = estimateTokensFromText(promptTextForEstimate) + imagePromptTokens;
    await this.assertInternalPlanGate(args, promptTokens);
    // Defensive default: same rationale as buildOllamaChatRequestBody — Ollama
    // Cloud's server-side num_predict default is too low for long answers.
    // Bug-hunt 2026-05-31, Fix 4 — pick the ctx baseline by provider so
    // local-ollama gets a tight 4_096 default and won't time out on CPU.
    const effectiveMaxTokens =
      maxTokens ??
      computeDefaultMaxTokensForProvider(provider, estimateTokensFromText(promptTextForEstimate));
    const requestedMaxTokens = Math.min(effectiveMaxTokens, HARD_MAX_OUTPUT_TOKENS);
    const thinkingSetting = internalGenerateThinking(args);
    const hold = await this.reserveInternalHold(args, promptTokens, requestedMaxTokens);
    return {
      hold,
      ...(thinkingSetting.reasoningEffort === undefined
        ? {}
        : { reasoningEffort: thinkingSetting.reasoningEffort }),
      thinkingRoomTokens: thinkingSetting.extraOutputTokens,
      provider,
      model,
      // Cloud Ollama (and any other provider routed through the OLLAMA
      // connector) speaks the *native* Ollama chat API at `/api/chat`, not
      // the OpenAI-compat path. resolveOllamaConnectorBaseUrl already pins
      // baseUrl to end with `/api`, so the URL here is `${baseUrl}/chat`.
      url: isOllamaConnector ? `${baseUrl}/chat` : `${baseUrl}/chat/completions`,
      // Connector baseUrl, declared from the base rather than from `url`.
      allowedHosts: declaredHost(baseUrl),
      apiKey,
      ...(gatewayHeaders === undefined ? {} : { gatewayHeaders }),
      isOllamaConnector,
      streaming: supportsStreaming !== false,
      promptTextForEstimate,
      systemPrompt,
      userPrompt,
      images,
      imagePromptTokens,
      // Always the hold's ceiling, never the one we asked for.
      cappedMaxTokens: Math.min(requestedMaxTokens, hold.maxOutputTokens),
    };
  }

  /**
   * The user's credit hold. A platform-paid call takes none: no wallet moves, and the unmetered shape makes
   * every later finalize and release a no-op. Its output is bounded by the `maxTokens` the caller stated.
   */
  private async reserveInternalHold(
    args: InternalGenerateArgs,
    promptTokens: number,
    requestedMaxTokens: number,
  ): Promise<PaygHold> {
    if (args.platformPaid === true) {
      this.logger.log(
        `generateOnce: platform-paid surface=${args.surface} requestId=${args.requestId ?? 'none'} ${args.provider}/${args.model} maxTokens=${String(requestedMaxTokens)}`,
      );
      return paygUnmeteredHold(requestedMaxTokens);
    }
    return this.accessControlService.reserveCredit({
      userId: args.userId,
      requestId: args.requestId ?? randomUUID(),
      ...(args.threadJobBudgetId ? { threadJobBudgetId: args.threadJobBudgetId } : {}),
      provider: normalizePaygProvider(args.provider),
      model: args.model,
      surface: args.surface,
      workflow: args.workflow ?? PAYG_WORKFLOW_INTERNAL_GENERATE,
      promptTokens,
      cachedPromptTokens: 0,
      requestedMaxOutputTokens: requestedMaxTokens,
    });
  }

  /**
   * The request body. Native Ollama shape (`options.num_predict` instead of
   * OpenAI's top-level `max_tokens`, and a `think` switch) for the OLLAMA
   * connector; OpenAI-compatible for everything else.
   *
   * `think` is OFF unless the caller asked: Ollama's output budget covers the
   * thinking AND the answer, so a model left to think can spend all of it
   * reasoning and return empty content (kimi, 2026-10-13). The chat path made
   * the same choice for the same reason (`resolveOllamaThink`).
   */
  private buildInternalGenerateBody(
    prepared: PreparedInternalGenerate,
    thinking: boolean | undefined,
    stream: boolean,
  ): OpenAiChatRequest | OllamaChatRequest {
    const { model, cappedMaxTokens } = prepared;
    if (prepared.isOllamaConnector) {
      return {
        model,
        messages: buildInternalGenerateOllamaMessages(prepared),
        stream,
        options: { num_predict: cappedMaxTokens },
        think: thinking ?? false,
      };
    }
    return {
      model,
      messages: buildInternalGenerateOpenAiMessages(prepared),
      stream,
      // Asks for the closing usage frame, so a streamed call settles on
      // measured tokens rather than an estimate.
      ...(stream ? { stream_options: { include_usage: true } } : {}),
      ...(prepared.reasoningEffort === undefined
        ? {}
        : { reasoning_effort: prepared.reasoningEffort }),
      ...this.outputCapField(model, internalGenerateMaxTokensWithRoom(prepared)),
    };
  }

  /**
   * The second half of a caller-settled call (ADR-250). CHARGE settles the named hold on the usage
   * `generate` reported and counts the tokens once; RELEASE gives it back and counts nothing. Both
   * can be repeated: auth settles a hold once. An unanswered CHARGE is a 503 the caller repeats.
   */
  async settleCallerGenerate(
    dto: InternalGenerateSettleDto,
  ): Promise<InternalGenerateSettleResponse> {
    const { reservationId, usage, toolCalls } = dto.settlement;
    const hold: PaygHold =
      reservationId === null
        ? paygUnmeteredHold(usage.completionTokens)
        : { ...paygUnmeteredHold(usage.completionTokens), metered: true, reservationId };
    const isCharge = dto.verdict === InternalGenerateSettlementVerdict.CHARGE;
    this.logger.log(
      `settleCallerGenerate: verdict=${dto.verdict} surface=${dto.surface} requestId=${dto.requestId} ${dto.provider}/${dto.model}`,
    );
    if (!isCharge) {
      if (hold.metered) await this.accessControlService.releaseCredit(hold, 'PROVIDER_ERROR');
      return { settled: false };
    }
    const outcome = hold.metered
      ? await this.accessControlService.finalizeCredit(hold, usage, { toolCalls })
      : undefined;
    if (hold.metered && outcome === undefined) {
      throw new BusinessException(
        'The credit hold could not be settled yet',
        INTERNAL_GENERATE_CODE_SETTLEMENT_UNCONFIRMED,
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    }
    this.recordInternalGenerateUsage(
      { userId: dto.userId, surface: dto.surface },
      {
        inputTokens: usage.promptTokens,
        outputTokens: usage.completionTokens,
        provider: dto.provider,
        model: dto.model,
      },
      hold,
      outcome,
    );
    const settledCost = this.disclosableCostOf(hold, outcome);
    return {
      settled: outcome?.settled ?? true,
      ...(settledCost === undefined ? {} : { costMicroUsd: settledCost }),
    };
  }

  /** The reply of a caller-settled call: the hold stays open and nothing is counted yet. */
  private heldForCaller(hold: PaygHold, response: InternalGenerateReply): InternalGenerateResponse {
    return {
      content: response.content,
      provider: response.provider,
      model: response.model,
      inputTokens: response.inputTokens,
      outputTokens: response.outputTokens,
      durationMs: response.latencyMs,
      clamped: hold.clamped,
      ...(response.unreportedOutputTokens === undefined
        ? {}
        : { unreportedOutputTokens: response.unreportedOutputTokens }),
      settlement: {
        reservationId: hold.metered ? hold.reservationId : null,
        usage: this.paygUsageOf(response),
        toolCalls: 0,
      },
    };
  }

  private async settleInternalGenerate(
    args: InternalGenerateArgs,
    hold: PaygHold,
    response: InternalGenerateReply,
  ): Promise<InternalGenerateResponse> {
    // A platform-paid caller books its own provider cost, thinking included.
    if (args.platformPaid !== true) {
      this.recordUnbilledThinking(args.userId, response, args.surface);
    }
    if (args.settlement === InternalGenerateSettlement.CALLER) {
      return this.heldForCaller(hold, response);
    }
    const outcome = await this.finalizePaygHold(hold, response);
    this.recordInternalGenerateUsage(args, response, hold, outcome);
    const settledCost = this.disclosableCostOf(hold, outcome);
    return {
      content: response.content,
      provider: response.provider,
      model: response.model,
      inputTokens: response.inputTokens,
      outputTokens: response.outputTokens,
      durationMs: response.latencyMs,
      clamped: hold.clamped,
      ...(settledCost === undefined ? {} : { costMicroUsd: settledCost }),
      // The caller pays the provider, so it is told every billed token, hidden thinking included.
      ...(args.platformPaid === true
        ? {
            platformPaid: true as const,
            ...(response.unreportedOutputTokens === undefined
              ? {}
              : { unreportedOutputTokens: response.unreportedOutputTokens }),
          }
        : {}),
    };
  }

  /**
   * Moves the token quota for one settled internal call. auth's credit settlement does not touch the token
   * windows, so without this a surface checks a quota it never uses up.
   *
   * A surface counts exactly where chat checks its quota (`INTERNAL_GENERATE_PLAN_GATED_SURFACES`). Once per
   * settled call: `settled: false` means another call with the same request id shared this hold and settled it,
   * and it was counted there. No reply (an unmetered call, a failed settle) is still a model call that ran.
   */
  private recordInternalGenerateUsage(
    args: InternalGenerateUsageOwner,
    usage: ChokepointUsage,
    hold: PaygHold,
    outcome: PaygFinalizeOutcome | undefined,
  ): void {
    const counted =
      INTERNAL_GENERATE_PLAN_GATED_SURFACES.includes(args.surface) ||
      INTERNAL_GENERATE_QUOTA_ONLY_SURFACES.includes(args.surface);
    if (args.platformPaid === true || !counted || outcome?.settled === false) {
      return;
    }
    void this.recordChokepointUsage(args.userId, usage, settledHoldIds(hold, outcome));
  }

  /**
   * The provider hop for `generateOnce`, so the hold is released on any throw.
   *
   * Split out because the reserve/release pairing has to wrap the request and
   * the non-2xx branch together: raising the provider error without giving the
   * hold back would leave the user's money parked until the sweeper reclaimed
   * it fifteen minutes later.
   *
   * With a `clientSignal` (the stream endpoint's buffered fallback) a failure
   * is also classified: a ceiling hit or a cancelled caller gets its own code
   * and release reason. Without one the error and the reason are untouched.
   */
  private async postGenerateOnce(args: {
    prepared: PreparedInternalGenerate;
    body: OpenAiChatRequest | OllamaChatRequest;
    startTime: number;
    timeoutMs: number;
    clientSignal?: AbortSignal;
  }): Promise<InternalGenerateReply> {
    const { prepared } = args;
    try {
      const response = await httpRequest<OpenAiChatResponse | OllamaChatResponse>({
        url: prepared.url,
        allowedHosts: prepared.allowedHosts,
        method: 'POST',
        headers: withConnectorGatewayHeaders(
          { Authorization: `Bearer ${prepared.apiKey}` },
          prepared.gatewayHeaders,
        ),
        body: args.body,
        timeoutMs: args.timeoutMs,
        ...(args.clientSignal === undefined ? {} : { signal: args.clientSignal }),
      });
      if (!response.ok) {
        this.logger.error(
          `generateOnce: ${prepared.provider} returned status=${String(response.status)} body=${redactProviderText(response.data)}`,
        );
        throw toProviderHttpFailure({
          status: response.status,
          body: response.data,
          failureCode: providerFailureCode(response.status),
          fallbackMessage: `Provider ${prepared.provider} returned ${String(response.status)}`,
        });
      }
      const reply = withEstimatedImageTokens(
        this.parseInternalGenerateReply(response.data, prepared, args.startTime),
        prepared.imagePromptTokens,
      );
      const hidden = unreportedOutputTokens(response.data);
      return hidden === 0 ? reply : { ...reply, unreportedOutputTokens: hidden };
    } catch (error: unknown) {
      if (args.clientSignal === undefined) {
        await this.accessControlService.releaseCredit(prepared.hold, 'PROVIDER_ERROR');
        throw error;
      }
      const failure = classifyGenerateFailure(error, args.clientSignal);
      await this.accessControlService.releaseCredit(prepared.hold, failure.releaseReason);
      throw failure.error;
    }
  }

  private parseInternalGenerateReply(
    data: OpenAiChatResponse | OllamaChatResponse,
    prepared: PreparedInternalGenerate,
    startTime: number,
  ): LlmResponse {
    const { provider, model, promptTextForEstimate } = prepared;
    if (prepared.isOllamaConnector) {
      const reply = data as OllamaChatResponse;
      // Told apart from an empty envelope before the shared parser (which
      // serves every chat surface) throws one code for both.
      assertOllamaReplyAnswered(reply, provider, model);
      return this.parseOllamaChatResponse(
        reply,
        provider,
        model,
        startTime,
        false,
        promptTextForEstimate,
      );
    }
    return this.parseCloudResponse(
      data as OpenAiChatResponse,
      provider,
      model,
      startTime,
      false,
      promptTextForEstimate,
    );
  }

  /**
   * The streaming provider hop of `generateOnceStream`.
   *
   * Aborts on its own clocks (idle, ceiling) and on the caller's signal, and
   * every exit gives the hold back under the reason that is true. The count of
   * characters already streamed is logged on a failure: the provider billed us
   * for those tokens and the hold is released regardless (the existing policy
   * for a failed call), so the loss has to be measurable.
   */
  private async streamGenerateOnce(args: {
    prepared: PreparedInternalGenerate;
    request: InternalGenerateArgs;
    startTime: number;
    options: InternalGenerateStreamOptions;
  }): Promise<LlmResponse> {
    const { prepared, options } = args;
    let streamedChars = 0;
    try {
      const result = await httpStream({
        url: prepared.url,
        allowedHosts: prepared.allowedHosts,
        method: 'POST',
        headers: withConnectorGatewayHeaders(
          { Authorization: `Bearer ${prepared.apiKey}` },
          prepared.gatewayHeaders,
        ),
        body: this.buildInternalGenerateBody(prepared, args.request.thinking, true),
        timeoutMs: INTERNAL_GENERATE_IDLE_TIMEOUT_MS,
        maxTotalMs: INTERNAL_GENERATE_MAX_TOTAL_MS,
        signal: options.signal,
      });
      if (!result.ok) {
        this.logger.error(
          `generateOnceStream: ${prepared.provider} returned status=${String(result.status)} body=${redactProviderText(result.errorBody)}`,
        );
        throw toProviderHttpFailure({
          status: result.status,
          body: result.errorBody,
          failureCode: providerFailureCode(result.status),
          fallbackMessage: `Provider ${prepared.provider} returned ${String(result.status)}`,
        });
      }
      const folded = await foldProviderStream(
        result.chunks,
        prepared.isOllamaConnector ? AiStreamProtocol.OLLAMA_NDJSON : AiStreamProtocol.OPENAI_SSE,
        (chunkChars) => {
          streamedChars += chunkChars;
          options.onActivity(chunkChars);
        },
      );
      return this.buildStreamedReply(folded, prepared, args.startTime);
    } catch (error: unknown) {
      const failure = classifyGenerateFailure(error, options.signal);
      // A caller who cancels after text was streamed still pays for it: the
      // provider generated those tokens. Settled on the character estimate,
      // capped at the hold; everything else goes back whole.
      // A caller who settles for itself is never charged by chat on its own (ADR-250).
      const settleCancelled =
        failure.releaseReason === 'CANCELLED' &&
        streamedChars > 0 &&
        args.request.settlement !== InternalGenerateSettlement.CALLER;
      this.logger.warn(
        `generateOnceStream: ${prepared.provider}/${prepared.model} failed after ${String(Date.now() - args.startTime)}ms, streamedChars=${String(streamedChars)}, hold ${settleCancelled ? 'settled on the streamed-character estimate' : `released as ${failure.releaseReason}`}`,
      );
      if (settleCancelled) {
        await this.settleCancelledGenerate(args.request, prepared, streamedChars);
      } else {
        await this.accessControlService.releaseCredit(prepared.hold, failure.releaseReason);
      }
      throw failure.error;
    }
  }

  /** A cancel after text: credit and token quota both settle on the same streamed-character estimate. */
  private async settleCancelledGenerate(
    request: InternalGenerateArgs,
    prepared: PreparedInternalGenerate,
    streamedChars: number,
  ): Promise<void> {
    const estimate = estimateCancelledStreamUsage({
      streamedChars,
      promptText: prepared.promptTextForEstimate,
      outputCeilingTokens: prepared.cappedMaxTokens,
    });
    const usage = { ...estimate, promptTokens: estimate.promptTokens + prepared.imagePromptTokens };
    const outcome = await this.accessControlService.finalizeCredit(prepared.hold, {
      ...usage,
      cachedPromptTokens: 0,
      reasoningTokens: 0,
    });
    this.recordInternalGenerateUsage(
      request,
      {
        inputTokens: usage.promptTokens,
        outputTokens: usage.completionTokens,
        provider: prepared.provider,
        model: prepared.model,
      },
      prepared.hold,
      outcome,
    );
  }

  /** The folded stream as the response the settlement and the caller read. */
  private buildStreamedReply(
    folded: FoldedProviderStream,
    prepared: PreparedInternalGenerate,
    startTime: number,
  ): LlmResponse {
    const buffered = this.readBufferedReplyFromStream(folded, prepared, startTime);
    if (buffered !== undefined) {
      return buffered;
    }
    const { content, reasoning } = resolveFoldedAnswer(folded);
    if (content.trim().length === 0) {
      // Bounded shape only, never the text itself. Whether the model spent its
      // budget thinking is what tells an operator to raise the budget or to
      // switch thinking off.
      this.logger.warn(
        `generateOnceStream: ${prepared.provider}/${prepared.model} returned no content (thinkingChars=${String(reasoning.length)} finishReason=${folded.finishReason ?? 'none'} completionTokens=${String(folded.completionTokens ?? 0)})`,
      );
    }
    assertAnswered(content, reasoning, prepared.provider, prepared.model);
    return {
      content,
      provider: prepared.provider,
      model: prepared.model,
      // The provider's own count, else an estimate: a settlement on zero would
      // bill a measured call at nothing.
      inputTokens:
        folded.promptTokens ??
        estimateTokensFromText(prepared.promptTextForEstimate) + prepared.imagePromptTokens,
      outputTokens: folded.completionTokens ?? estimateTokensFromText(`${content}${reasoning}`),
      // Absent stays absent: "the provider told us nothing" is not a zero.
      ...(folded.cachedPromptTokens === undefined
        ? {}
        : { cachedPromptTokens: folded.cachedPromptTokens }),
      ...(folded.cacheCreationPromptTokens === undefined
        ? {}
        : { cacheCreationPromptTokens: folded.cacheCreationPromptTokens }),
      ...(folded.reasoningTokens === undefined ? {} : { reasoningTokens: folded.reasoningTokens }),
      ...(folded.unreportedOutputTokens === undefined
        ? {}
        : { unreportedOutputTokens: folded.unreportedOutputTokens }),
      ...audioUsageOf(folded),
      latencyMs: Date.now() - startTime,
      finishReason: folded.finishReason,
      usedFallback: false,
      ...(reasoning.length > 0 ? { reasoning } : {}),
    };
  }

  /**
   * A provider that answered `stream: true` with one plain JSON document (it
   * cannot stream and its connector did not say so). The SSE reader finds
   * nothing in it, so the raw body is read as the buffered reply it is. No
   * activity was sent for it, which is true: no bytes arrived until the end.
   */
  private readBufferedReplyFromStream(
    folded: FoldedProviderStream,
    prepared: PreparedInternalGenerate,
    startTime: number,
  ): LlmResponse | undefined {
    if (folded.sawFragment || prepared.isOllamaConnector) {
      return undefined;
    }
    const record = parseJsonObject(folded.rawBody);
    if (record === undefined || !Array.isArray(record['choices'])) {
      return undefined;
    }
    const response = this.parseCloudResponse(
      record as OpenAiChatResponse,
      prepared.provider,
      prepared.model,
      startTime,
      false,
      prepared.promptTextForEstimate,
    );
    assertAnswered(response.content, '', prepared.provider, prepared.model);
    return response;
  }

  private async callOllama(
    model: string,
    context: AssembledContext,
    startTime: number,
    usedFallback: boolean,
    threadSettings?: ThreadSettings,
    executionOptions?: ExecutionOptions,
    // A timed-out Compare lane's signal (simulateOllamaStream); absent elsewhere.
    abortSignal?: AbortSignal,
  ): Promise<LlmResponse> {
    const resolvedModel = await this.resolveModel(model);
    this.logger.log(`callOllama: calling model=${resolvedModel}`);
    const config = AppConfig.get();
    // `/api/generate` is prompt-completion — no message array, no roles,
    // nothing to attach tools to. When this call carries a Runtime V2 tool
    // catalog it must go to the native `/chat` surface instead, which is the
    // only local-Ollama path that can express a tool call at all.
    if (this.hasNativeToolCatalog(executionOptions)) {
      return this.callOllamaChat(
        resolvedModel,
        context,
        startTime,
        usedFallback,
        threadSettings,
        executionOptions,
        abortSignal,
      );
    }
    const requestBody = this.buildOllamaRequest(
      resolvedModel,
      context,
      threadSettings,
      executionOptions,
      model,
    );
    this.markProviderDispatch(context, abortSignal);
    const response = await httpRequest<OllamaGenerateResponse>({
      url: `${config.OLLAMA_SERVICE_URL}/api/v1/ollama/generate`,
      method: 'POST',
      headers: { Authorization: buildInterServiceAuthHeader() },
      body: requestBody,
      timeoutMs: config.OLLAMA_GENERATE_TIMEOUT_MS,
      ...(abortSignal === undefined ? {} : { signal: abortSignal }),
    });
    if (!response.ok) {
      this.logger.error(
        `callOllama: Ollama returned error status=${String(response.status)} body=${redactProviderText(response.data)}`,
      );
      throw toProviderHttpFailure({
        status: response.status,
        body: response.data,
        failureCode: 'OLLAMA_REQUEST_FAILED',
        fallbackMessage: `Ollama service returned status ${String(response.status)}`,
      });
    }
    return this.buildOllamaResponse(response.data, startTime, usedFallback, requestBody.prompt);
  }

  // Local-Ollama agent lane. Reuses the exact same translation, transcript
  // rendering and reverse mapping as the Cloud-Ollama lane — the only
  // difference is the hop through ollama-service rather than a direct call.
  private async callOllamaChat(
    resolvedModel: string,
    context: AssembledContext,
    startTime: number,
    usedFallback: boolean,
    threadSettings: ThreadSettings | undefined,
    executionOptions: ExecutionOptions | undefined,
    abortSignal?: AbortSignal,
  ): Promise<LlmResponse> {
    const config = AppConfig.get();
    const body = this.buildOllamaChatRequestBody(
      resolvedModel,
      context,
      threadSettings,
      executionOptions,
    );
    this.logger.log(
      `callOllamaChat: POST /ollama/chat model=${resolvedModel} tools=${String(body.tools?.length ?? 0)}`,
    );
    this.markProviderDispatch(context, abortSignal);
    const response = await httpRequest<OllamaChatResponse>({
      url: `${config.OLLAMA_SERVICE_URL}/api/v1/ollama/chat`,
      method: 'POST',
      headers: { Authorization: buildInterServiceAuthHeader() },
      body: { ...body, model: resolvedModel, keepAlive: config.OLLAMA_KEEP_ALIVE },
      timeoutMs: config.OLLAMA_GENERATE_TIMEOUT_MS,
      ...(abortSignal === undefined ? {} : { signal: abortSignal }),
    });
    if (!response.ok) {
      this.logger.error(`callOllamaChat: failed status=${String(response.status)}`);
      throw toProviderHttpFailure({
        status: response.status,
        body: response.data,
        failureCode: 'OLLAMA_REQUEST_FAILED',
        fallbackMessage: `Ollama service returned status ${String(response.status)}`,
      });
    }
    return this.parseOllamaChatResponse(
      response.data,
      OLLAMA_PROVIDER,
      resolvedModel,
      startTime,
      usedFallback,
      this.buildPromptTextForEstimate(context),
      executionOptions,
    );
  }

  private buildOllamaRequest(
    resolvedModel: string,
    context: AssembledContext,
    threadSettings: ThreadSettings | undefined,
    executionOptions: ExecutionOptions | undefined,
    originalModel: string,
  ): OllamaGenerateRequest {
    const config = AppConfig.get();
    this.logger.debug('callOllama: building prompt string from context');
    const prompt = this.contextAssembly.buildPromptString(context);
    const constrainedPrompt =
      executionOptions?.applyShortResponseConstraint === true
        ? this.applyShortResponseConstraint(prompt)
        : prompt;
    this.logger.debug(`callOllama: prompt built — length=${String(prompt.length)} chars`);
    // Only images this lane's model can see (ADR-120): a text-only local model
    // gets the OCR note in the prompt, never the bytes.
    const images = nativeImageContents(context);
    this.logger.debug(`callOllama: found ${String(images.length)} images for multimodal input`);
    const resolvedMaxOutputTokens =
      executionOptions?.maxOutputTokens ??
      this.resolveMaxOutputTokens('AUTO', threadSettings, false, originalModel);
    // Bug-hunt 2026-05-31, Fix 3 — local Ollama manages ctx internally,
    // but we still want to pass an explicit `num_predict` from our side
    // so the runtime cannot silently truncate at its own ceiling. When
    // neither the caller nor the thread pinned a cap, compute a safe
    // default from `ctxSize - promptTokensEstimate - SAFETY_MARGIN`.
    //
    // Bug-hunt 2026-05-31, Fix 4 — this is the local-Ollama path; we
    // explicitly use the OLLAMA_PROVIDER baseline (4_096) here so CPU
    // 14B/27B models don't time out trying to produce ~31_500 tokens
    // inside the 5-min HTTP timeout.
    const maxOutputTokens =
      resolvedMaxOutputTokens ??
      computeDefaultMaxTokensForProvider(OLLAMA_PROVIDER, estimateTokensFromText(prompt));
    return {
      model: resolvedModel,
      prompt: constrainedPrompt,
      stream: false,
      think: false,
      keep_alive: config.OLLAMA_KEEP_ALIVE,
      options: {
        temperature: threadSettings?.temperature ?? 0.2,
        num_predict: maxOutputTokens,
      },
      ...(images.length > 0 ? { images } : {}),
    };
  }

  private buildOllamaResponse(
    data: OllamaGenerateResponse,
    startTime: number,
    usedFallback: boolean,
    promptText?: string,
  ): LlmResponse {
    const latencyMs = Date.now() - startTime;
    const thinkingLength = data.thinking?.length ?? 0;
    this.logger.debug(
      `callOllama: response received — done=${String(data.done)} responseLen=${String(data.response.length)}`,
    );
    if (data.response.trim().length === 0) {
      this.logger.warn(
        `callOllama: model=${data.model} returned no visible answer (thinkingLen=${String(thinkingLength)})`,
      );
      throw new BusinessException(
        'Local model returned no visible answer',
        'OLLAMA_EMPTY_RESPONSE',
      );
    }
    // Feature 2 — native Ollama generate reports promptEvalCount / evalCount;
    // estimate the missing side from text when either is absent.
    const usage = extractOllamaUsage(data, { promptText, completionText: data.response });
    this.logger.log(
      `callOllama: completed model=${data.model} latencyMs=${String(latencyMs)} inputTokens=${String(usage.promptTokens)} outputTokens=${String(usage.completionTokens)} tokenSource=${usage.source}`,
    );
    return {
      content: data.response,
      provider: OLLAMA_PROVIDER,
      model: data.model,
      ...this.buildTokenUsageFields(usage),
      latencyMs,
      // Propagate the truthful done_reason ("length", "stop", "tool_calls", …)
      // from Ollama when present so the truncation signal survives — the
      // previous boolean fallback (`done ? 'stop' : 'incomplete'`) was
      // throwing away `done_reason: 'length'` and hiding mid-sentence
      // ctx-size exhaustion. Bug-hunt 2026-05-31, Fix 2.
      finishReason: data.done_reason ?? (data.done ? 'stop' : 'incomplete'),
      usedFallback,
    };
  }

  private async callLlamacpp(
    provider: string,
    model: string,
    context: AssembledContext,
    startTime: number,
    usedFallback: boolean,
    threadSettings?: ThreadSettings,
    executionOptions?: ExecutionOptions,
  ): Promise<LlmResponse> {
    this.logger.log(`callLlamacpp: provider=${provider} model=${model}`);
    const config = AppConfig.get();
    const requestBody = this.buildChatRequestBody(
      provider,
      model,
      context,
      threadSettings,
      executionOptions,
    );
    const url = `${config.LLAMACPP_SERVICE_URL}/api/v1/v1/chat/completions`;
    this.logger.debug(`callLlamacpp: POST ${url}`);
    this.markProviderDispatch(context, context.callAbortSignal);
    const response = await httpRequest<OpenAiChatResponse>({
      url,
      method: 'POST',
      headers: { Authorization: buildInterServiceAuthHeader() },
      body: requestBody,
      timeoutMs: config.OLLAMA_GENERATE_TIMEOUT_MS,
      ...(context.callAbortSignal === undefined ? {} : { signal: context.callAbortSignal }),
    });

    if (!response.ok) {
      this.logger.error(
        `callLlamacpp: llama.cpp returned error status=${String(response.status)} body=${redactProviderText(response.data)}`,
      );
      throw toProviderHttpFailure({
        status: response.status,
        body: response.data,
        failureCode: 'LLAMACPP_REQUEST_FAILED',
        fallbackMessage: `llama.cpp service returned status ${String(response.status)}`,
      });
    }

    const promptText = this.buildPromptTextForEstimate(context);
    const result = this.parseCloudResponse(
      response.data,
      provider,
      model,
      startTime,
      usedFallback,
      promptText,
      executionOptions,
    );
    this.logger.log(
      `callLlamacpp: completed model=${model} latencyMs=${String(result.latencyMs)} inputTokens=${String(result.inputTokens ?? 0)} outputTokens=${String(result.outputTokens ?? 0)}`,
    );
    return result;
  }

  private async callCloudProvider(
    provider: string,
    model: string,
    context: AssembledContext,
    startTime: number,
    usedFallback: boolean,
    threadSettings?: ThreadSettings,
    executionOptions?: ExecutionOptions,
    _streamContext?: StreamContext,
    abortSignal?: AbortSignal,
  ): Promise<LlmResponse> {
    this.logger.log(`callCloudProvider: calling ${provider}/${model}`);
    const config = AppConfig.get();
    this.logger.debug(`callCloudProvider: resolving provider config for ${provider}`);
    const { baseUrl, apiKey, gatewayHeaders } = await this.resolveProviderConfig(provider);
    this.logger.debug(`callCloudProvider: config resolved — baseUrl=${baseUrl}`);

    const isOllamaConnector = provider === OLLAMA_CONNECTOR_PROVIDER;
    // The SAME predicate the body builder uses: a tool-carrying Gemini turn is
    // the OpenAI-compatible body, so it must also go to the compatible URL,
    // headers and parser (it used to hit :generateContent with a
    // chat/completions body whenever a video was attached).
    const isNativeGemini = this.usesGeminiNativeBody(provider, context, executionOptions);
    const requestBody = await this.buildCloudProviderRequestBody({
      provider,
      model,
      context,
      apiKey,
      threadSettings,
      executionOptions,
      isOllamaConnector,
      abortSignal,
    });
    const isNativeAnthropic = this.usesAnthropicNativeTransport(provider, executionOptions);
    // gpt-5.6+ tool turns: URL, body and reply are translated together, here.
    // For OPENAI the builder always returns the Chat Completions body.
    const usesResponses = needsOpenAiResponsesApi(
      provider,
      model,
      requestBody as OpenAiChatRequest,
    );
    const chatUrl = isNativeAnthropic
      ? buildAnthropicMessagesUrl(baseUrl)
      : this.resolveCloudProviderUrl(baseUrl, model, isOllamaConnector, isNativeGemini);
    const url = usesResponses ? `${baseUrl}${OPENAI_RESPONSES_PATH}` : chatUrl;
    this.logger.debug(
      `callCloudProvider: request body built — messageCount=${String(this.countCloudRequestMessages(requestBody))}`,
    );
    this.logger.debug(`callCloudProvider: sending POST to ${url}`);
    this.markProviderDispatch(context, abortSignal);
    const responseData = await this.postCloudProviderRequest(
      provider,
      url,
      // Connector baseUrl — the native-Gemini branch of resolveCloudProviderUrl
      // only trims a path suffix, so the host is the baseUrl's either way.
      declaredHost(baseUrl),
      apiKey,
      isNativeGemini,
      usesResponses ? toOpenAiResponsesRequest(requestBody as OpenAiChatRequest) : requestBody,
      config.OLLAMA_GENERATE_TIMEOUT_MS,
      abortSignal,
      gatewayHeaders,
      isNativeAnthropic,
    );
    this.logger.debug('callCloudProvider: parsing cloud response');
    const promptText = this.buildPromptTextForEstimate(context);
    const result = this.parseCloudProviderResponse(
      usesResponses ? readOpenAiResponsesReply(responseData) : responseData,
      isNativeGemini,
      provider,
      model,
      startTime,
      usedFallback,
      promptText,
      executionOptions,
    );
    this.logger.log(
      `callCloudProvider: completed ${provider}/${model} latencyMs=${String(result.latencyMs)} inputTokens=${String(result.inputTokens ?? 0)} outputTokens=${String(result.outputTokens ?? 0)}`,
    );
    return result;
  }

  private resolveCloudProviderUrl(
    baseUrl: string,
    model: string,
    isOllamaConnector: boolean,
    isNativeGemini: boolean,
  ): string {
    if (isOllamaConnector) {
      return `${baseUrl}/chat`;
    }
    if (isNativeGemini) {
      const trimmedBaseUrl = baseUrl.endsWith('/') ? baseUrl.slice(0, -1) : baseUrl;
      const nativeBaseUrl = trimmedBaseUrl.endsWith(GEMINI_OPENAI_COMPATIBILITY_SUFFIX)
        ? trimmedBaseUrl.slice(0, -GEMINI_OPENAI_COMPATIBILITY_SUFFIX.length)
        : trimmedBaseUrl;
      return geminiGenerateContentUrl(nativeBaseUrl, model);
    }
    return `${baseUrl}/chat/completions`;
  }

  private countCloudRequestMessages(requestBody: CloudProviderRequestBody): number {
    return 'messages' in requestBody ? requestBody.messages.length : requestBody.contents.length;
  }

  private async postCloudProviderRequest(
    provider: string,
    url: string,
    allowedHosts: ReadonlySet<string>,
    apiKey: string,
    isNativeGemini: boolean,
    requestBody: CloudProviderRequestBody | OpenAiResponsesRequest,
    timeoutMs: number,
    abortSignal?: AbortSignal,
    gatewayHeaders?: Record<string, string>,
    isNativeAnthropic = false,
  ): Promise<
    | OpenAiChatResponse
    | OllamaChatResponse
    | GeminiGenerateContentResponse
    | AnthropicMessagesResponse
  > {
    const providerHeaders = this.cloudAuthHeaders(apiKey, isNativeGemini, isNativeAnthropic);
    const response = await httpRequest<
      | OpenAiChatResponse
      | OllamaChatResponse
      | GeminiGenerateContentResponse
      | AnthropicMessagesResponse
    >({
      url,
      allowedHosts,
      method: 'POST',
      headers: withConnectorGatewayHeaders(providerHeaders, gatewayHeaders),
      body: requestBody,
      timeoutMs,
      signal: abortSignal,
    });
    if (!response.ok) {
      this.logger.error(
        `callCloudProvider: ${provider} returned error status=${String(response.status)} body=${redactProviderText(response.data)}`,
      );
      throw toProviderHttpFailure({
        status: response.status,
        body: response.data,
        failureCode: providerFailureCode(response.status),
        fallbackMessage: `Cloud provider ${provider} returned status ${String(response.status)}`,
      });
    }
    return response.data;
  }

  // Auth headers per wire shape: Anthropic's own Messages API takes x-api-key,
  // native Gemini x-goog-api-key, everything else a Bearer token.
  private cloudAuthHeaders(
    apiKey: string,
    isNativeGemini: boolean,
    isNativeAnthropic: boolean,
  ): Record<string, string> {
    if (isNativeAnthropic) {
      return buildAnthropicNativeHeaders(apiKey);
    }
    return isNativeGemini ? { 'x-goog-api-key': apiKey } : { Authorization: `Bearer ${apiKey}` };
  }

  private parseCloudProviderResponse(
    data:
      | OpenAiChatResponse
      | OllamaChatResponse
      | GeminiGenerateContentResponse
      | AnthropicMessagesResponse,
    isNativeGemini: boolean,
    provider: string,
    model: string,
    startTime: number,
    usedFallback: boolean,
    promptText: string,
    executionOptions?: ExecutionOptions,
  ): LlmResponse {
    if (this.usesAnthropicNativeTransport(provider, executionOptions)) {
      return this.parseAnthropicMessagesResponse(
        data as AnthropicMessagesResponse,
        provider,
        model,
        startTime,
        usedFallback,
        promptText,
        executionOptions,
      );
    }
    if (isNativeGemini) {
      return this.parseGeminiResponse(
        data as GeminiGenerateContentResponse,
        provider,
        model,
        startTime,
        usedFallback,
        promptText,
      );
    }
    return provider === OLLAMA_CONNECTOR_PROVIDER
      ? this.parseOllamaChatResponse(
          data as OllamaChatResponse,
          provider,
          model,
          startTime,
          usedFallback,
          promptText,
          executionOptions,
        )
      : this.parseCloudResponse(
          data as OpenAiChatResponse,
          provider,
          model,
          startTime,
          usedFallback,
          promptText,
          executionOptions,
        );
  }

  // Ollama Cloud agentic tool loop.
  //
  // Posts /api/chat with tools enabled, and while the model emits
  // `tool_calls`, executes each call via /api/web_search or /api/web_fetch,
  // appends the result as a `tool` message, and re-POSTs. Returns the
  // final LlmResponse with `toolTranscript` set so the FE can render an
  // expandable trace under the assistant message.
  //
  // Caps: OLLAMA_TOOL_LOOP_MAX_ITERATIONS turns,
  // OLLAMA_TOOL_LOOP_TOTAL_TIMEOUT_MS wall clock (both env-overridable
  // via AppConfig — see `app.config.ts`). When either cap is hit, the
  // loop emits a TOOL_LOOP_CAP_REACHED lifecycle event and issues ONE
  // final POST without the `tools` field, forcing the model to produce a
  // text-only synthesis from the evidence already gathered. The
  // transcript carries `capReached=true` AND `gracefullyWrapped=true` on
  // that path. If the wrap-up POST itself fails, the partial accumulated
  // content is returned with `gracefullyWrapped=false` so the FE can
  // render a clear error hint instead of a misleading complete answer.
  // METERING: every turn takes its OWN PAYG hold (`<run>:turn:<n>`) and settles
  // it against that turn's own usage. So a caller must NOT reach this loop
  // through `callProvider`/`streamCandidate` - the chokepoint's hold would
  // cover the same completions a second time. Today nothing does; the loop is
  // entered directly.
  async runOllamaCloudToolLoop(args: {
    provider: string;
    model: string;
    initialBody: OllamaChatRequest;
    baseUrl: string;
    apiKey: string;
    gatewayHeaders?: Record<string, string>;
    startTime: number;
    usedFallback: boolean;
    context: AssembledContext;
    streamThreadId?: string;
    crawlRetrieval?: CrawlRetrievalContext;
    holdLedger?: ToolLoopHoldLedger;
  }): Promise<LlmResponse> {
    const { provider, model, initialBody, baseUrl, apiKey, startTime, streamThreadId } = args;
    const { holdLedger = { settled: [], unsettled: 0 } } = args;
    const config = AppConfig.get();
    const url = `${baseUrl}/chat`;
    // Declared once from the connector BASE url and threaded through every
    // turn of the loop, so no hop recomputes it from its own finished url.
    const allowedHosts = declaredHost(baseUrl);
    const maxIterations = config.OLLAMA_TOOL_LOOP_MAX_ITERATIONS;
    const totalTimeoutMs = config.OLLAMA_TOOL_LOOP_TOTAL_TIMEOUT_MS;
    const promptText = this.buildPromptTextForEstimate(args.context);
    const usageRunId = `${streamThreadId ?? 'buffered'}:${String(startTime)}`;
    // What every turn and the wrap-up POST share, hold ledger included.
    const turnBase = {
      url,
      allowedHosts,
      apiKey,
      gatewayHeaders: args.gatewayHeaders,
      provider,
      model,
      initialBody,
      streamThreadId,
      maxIterations,
      totalTimeoutMs,
      userId: args.context.userId,
      usageRunId,
      promptText,
      holdLedger,
    };
    const stopSignal = args.context.userStopSignal;
    const loopResult = await this.driveToolLoopTurns({
      ...turnBase,
      stopSignal,
      baseUrl,
      startTime,
      generateTimeoutMs: config.OLLAMA_GENERATE_TIMEOUT_MS,
      crawlRetrieval: args.crawlRetrieval,
      context: args.context,
    });
    // At either cap with pending tool_calls, one final POST with NO `tools` makes
    // the model answer from the evidence already gathered.
    let { lastData } = loopResult;
    let gracefullyWrapped = false;
    if (loopResult.capReached && !isAbortedSignal(stopSignal)) {
      const wrapUp = await this.runToolLoopWrapUp({
        ...turnBase,
        stopSignal,
        messages: loopResult.messages,
        timeoutMs: config.OLLAMA_GENERATE_TIMEOUT_MS,
        // One past the last turn, so the wrap-up gets its own hold.
        iteration: loopResult.iteration + 1,
      });
      if (wrapUp !== null) {
        lastData = wrapUp;
        gracefullyWrapped = true;
      }
    }

    const result = this.finalizeToolLoopResult({
      provider,
      model,
      usedFallback: args.usedFallback,
      context: args.context,
      startTime,
      iteration: loopResult.iteration,
      capReached: loopResult.capReached,
      gracefullyWrapped,
      turns: loopResult.turns,
      lastData,
    });
    return isAbortedSignal(stopSignal) ? stoppedToolLoopResult(result, lastData) : result;
  }

  // Drives the agentic turn loop until either the model stops emitting
  // tool_calls, the iteration cap, or the wall-clock budget is hit.
  // Mutates a local `messages` list with assistant + tool messages so the
  // wrap-up POST sees the full history. Returns the accumulated transcript
  // turns, the final response, and whether either cap fired.
  private async driveToolLoopTurns(args: {
    url: string;
    allowedHosts: ReadonlySet<string>;
    apiKey: string;
    gatewayHeaders?: Record<string, string>;
    baseUrl: string;
    provider: string;
    model: string;
    initialBody: OllamaChatRequest;
    startTime: number;
    streamThreadId: string | undefined;
    maxIterations: number;
    totalTimeoutMs: number;
    generateTimeoutMs: number;
    userId: string;
    usageRunId: string;
    promptText: string;
    crawlRetrieval?: CrawlRetrievalContext;
    context: AssembledContext; // proves what `web_fetch` may read and vets every web call
    holdLedger: ToolLoopHoldLedger;
    stopSignal?: AbortSignal | undefined;
  }): Promise<ToolLoopOutcome> {
    const messages: OllamaChatMessage[] = [...args.initialBody.messages];
    const turns: OllamaToolTranscriptTurn[] = [];
    let iteration = 0;
    let capReached = false;
    let lastData: OllamaChatResponse | undefined;
    // One allowance of web calls for the whole answer, whatever its turns ask (ADR-244 amendment).
    const webBudget: ToolLoopWebBudget = { searches: 0, fetches: 0 };
    while (iteration < args.maxIterations && !isAbortedSignal(args.stopSignal)) {
      iteration += 1;
      if (this.toolLoopTimedOut(args.startTime, iteration, args.totalTimeoutMs)) {
        capReached = true;
        break;
      }
      const turnResult = await this.postOneToolLoopTurn({
        url: args.url,
        allowedHosts: args.allowedHosts,
        apiKey: args.apiKey,
        gatewayHeaders: args.gatewayHeaders,
        initialBody: args.initialBody,
        messages,
        provider: args.provider,
        iteration,
        timeoutMs: args.generateTimeoutMs,
        userId: args.userId,
        model: args.model,
        baseRequestId: args.usageRunId,
        promptText: args.promptText,
        holdLedger: args.holdLedger,
        stopSignal: args.stopSignal,
      });
      lastData = turnResult.data;
      if (turnResult.toolCalls.length === 0 || isAbortedSignal(args.stopSignal)) break;
      await this.advanceToolLoopWithToolCalls({
        messages,
        turns,
        turnContent: turnResult.content,
        toolCalls: turnResult.toolCalls,
        baseUrl: args.baseUrl,
        apiKey: args.apiKey,
        timeoutMs: args.generateTimeoutMs,
        streamThreadId: args.streamThreadId,
        provider: args.provider,
        model: args.model,
        iteration,
        userId: args.userId,
        usageRunId: args.usageRunId,
        crawlRetrieval: args.crawlRetrieval,
        context: args.context,
        webBudget,
        stopSignal: args.stopSignal,
      });
    }
    if (this.toolLoopExhaustedWithPendingCalls(iteration, lastData, args.maxIterations)) {
      capReached = true;
    }
    return { iteration, capReached, turns, messages, lastData };
  }

  // Issues ONE final POST without the `tools` field, asking the model to
  // synthesize a comprehensive answer from the evidence already gathered.
  // Emits a TOOL_LOOP_CAP_REACHED lifecycle event before the POST so the
  // FE can render a "research budget reached" hint. Returns the parsed
  // response on success, or `null` if the POST itself fails — the caller
  // falls back to the partial accumulated content with
  // `gracefullyWrapped=false` in that case.
  private async runToolLoopWrapUp(args: {
    url: string;
    allowedHosts: ReadonlySet<string>;
    apiKey: string;
    gatewayHeaders?: Record<string, string>;
    initialBody: OllamaChatRequest;
    messages: OllamaChatMessage[];
    provider: string;
    timeoutMs: number;
    streamThreadId: string | undefined;
    maxIterations: number;
    totalTimeoutMs: number;
    userId: string;
    model: string;
    usageRunId: string;
    promptText: string;
    iteration: number;
    holdLedger: ToolLoopHoldLedger;
    stopSignal?: AbortSignal | undefined;
  }): Promise<OllamaChatResponse | null> {
    const { url, apiKey, initialBody, messages, provider, timeoutMs, streamThreadId } = args;
    this.emitToolLoopCapReached(streamThreadId, args.maxIterations, args.totalTimeoutMs);
    // The wrap-up is a real completion against a transcript that is now at its
    // longest, so it is the most expensive call of the run. It gets its own
    // hold like every other turn.
    const hold = await this.reserveToolLoopTurn({
      userId: args.userId,
      provider,
      model: args.model,
      baseRequestId: args.usageRunId,
      iteration: args.iteration,
      promptText: args.promptText,
      initialBody,
      wrapUp: true,
    });
    const wrappedMessages: OllamaChatMessage[] = [
      ...messages,
      { role: 'system', content: OLLAMA_TOOL_LOOP_WRAPUP_INSTRUCTION },
    ];
    // Strip the `tools` field so the model has no choice but to produce
    // a text answer. Keep every other initialBody knob (model, options,
    // temperature, …) so the wrap-up call stays consistent with the run.
    const { tools: _omittedTools, ...rest } = initialBody as OllamaChatRequest & {
      tools?: unknown;
    };
    const body: OllamaChatRequest = { ...rest, messages: wrappedMessages };
    try {
      const response = await httpRequest<OllamaChatResponse>({
        url,
        allowedHosts: args.allowedHosts,
        method: 'POST',
        headers: withConnectorGatewayHeaders(
          { Authorization: `Bearer ${apiKey}` },
          args.gatewayHeaders,
        ),
        body,
        timeoutMs,
        ...(args.stopSignal === undefined ? {} : { signal: args.stopSignal }),
      });
      if (!response.ok) {
        await this.accessControlService.releaseCredit(hold, 'PROVIDER_ERROR');
        this.logger.warn(
          `runToolLoopWrapUp: ${provider} wrap-up POST failed status=${String(response.status)} — falling back to partial content`,
        );
        return null;
      }
      const content = response.data.message?.content ?? '';
      await this.finalizeToolLoopTurn(
        hold,
        response.data,
        args.promptText,
        content,
        args.holdLedger,
      );
      this.logger.log(
        `runToolLoopWrapUp: wrap-up synthesized ${String(content.length)} chars for ${provider}`,
      );
      return response.data;
    } catch (error: unknown) {
      await this.closeFailedWrapUp(hold, args);
      this.logger.warn(
        `runToolLoopWrapUp: wrap-up POST threw — ${error instanceof Error ? error.message : 'unknown'} — falling back to partial content`,
      );
      return null;
    }
  }

  // The wrap-up swallows its own failure and returns partial content, so its hold ends here: nothing downstream
  // knows it exists. A Stop settles it on the prompt the model had; any other failure gives it back.
  private async closeFailedWrapUp(
    hold: PaygHold,
    args: {
      stopSignal?: AbortSignal | undefined;
      promptText: string;
      holdLedger: ToolLoopHoldLedger;
    },
  ): Promise<void> {
    if (isAbortedSignal(args.stopSignal)) {
      await this.finalizeToolLoopTurn(hold, undefined, args.promptText, '', args.holdLedger);
      return;
    }
    await this.accessControlService.releaseCredit(hold, 'PROVIDER_ERROR');
  }

  // SSE lifecycle event so the FE can render a small "research budget
  // reached — synthesizing a final answer" note under the assistant
  // message while the wrap-up POST is in flight.
  private emitToolLoopCapReached(
    threadId: string | undefined,
    maxIterations: number,
    totalTimeoutMs: number,
  ): void {
    if (threadId === undefined) {
      return;
    }
    this.chatStreamService.emitProgressStage(threadId, StreamEventType.TOOL_LOOP_CAP_REACHED, {
      label: 'Research budget reached',
      description: `Synthesizing a final answer from the evidence already gathered (cap: ${String(maxIterations)} turns / ${String(Math.round(totalTimeoutMs / 1000))}s).`,
      actorType: ProgressActorType.SYSTEM,
      actorName: 'Ollama agentic tools',
      stageId: 'ollama-tool:cap-reached',
      status: 'active',
    });
  }

  // Wall-clock guard for the agentic loop. Returns true (and warns) when
  // the cumulative elapsed time since loop entry exceeds the configured
  // total budget, so the outer loop can flip capReached and bail.
  private toolLoopTimedOut(startTime: number, iteration: number, totalTimeoutMs: number): boolean {
    const elapsed = Date.now() - startTime;
    if (elapsed >= totalTimeoutMs) {
      this.logger.warn(
        `runOllamaCloudToolLoop: total timeout reached after ${String(elapsed)}ms — capping at turn ${String(iteration - 1)}`,
      );
      return true;
    }
    return false;
  }

  // POST one /chat turn and return the parsed message + tool_calls. Throws
  // CLOUD_PROVIDER_REQUEST_FAILED on non-2xx so the caller bubbles up to
  // the normal cloud-provider error path.
  private async postOneToolLoopTurn(args: {
    url: string;
    allowedHosts: ReadonlySet<string>;
    apiKey: string;
    gatewayHeaders?: Record<string, string>;
    initialBody: OllamaChatRequest;
    messages: OllamaChatMessage[];
    provider: string;
    iteration: number;
    timeoutMs: number;
    userId: string;
    model: string;
    baseRequestId: string;
    promptText: string;
    holdLedger: ToolLoopHoldLedger;
    stopSignal?: AbortSignal | undefined;
  }): Promise<ToolLoopTurnResult> {
    const { url, apiKey, initialBody, messages, provider, iteration, timeoutMs } = args;
    const body: OllamaChatRequest = { ...initialBody, messages };
    this.logger.debug(
      `runOllamaCloudToolLoop: turn=${String(iteration)} POST ${url} messageCount=${String(messages.length)}`,
    );
    // Each turn takes its OWN hold, keyed `<run>:turn:<n>`. A ten-turn agentic
    // run is ten paid completions; billing it as one was the U11 finding, and
    // the transcript grows with every turn so the later ones are the expensive
    // ones. The turn number in the key keeps the holds distinct while a retry
    // of the same turn reuses its own.
    const hold = await this.reserveToolLoopTurn(args);
    if (isAbortedSignal(args.stopSignal)) {
      // Stopped while the hold was taken: nothing was sent, so nothing is billed.
      await this.accessControlService.releaseCredit(hold, 'CANCELLED');
      return stoppedToolLoopTurn(args.model, false);
    }
    let response: Awaited<ReturnType<typeof httpRequest<OllamaChatResponse>>>;
    try {
      response = await httpRequest<OllamaChatResponse>({
        url,
        allowedHosts: args.allowedHosts,
        method: 'POST',
        headers: withConnectorGatewayHeaders(
          { Authorization: `Bearer ${apiKey}` },
          args.gatewayHeaders,
        ),
        body,
        timeoutMs,
        ...(args.stopSignal === undefined ? {} : { signal: args.stopSignal }),
      });
    } catch (error: unknown) {
      if (isAbortedSignal(args.stopSignal)) {
        // The model had the turn: its hold settles once, on the prompt, with no output.
        await this.finalizeToolLoopTurn(hold, undefined, args.promptText, '', args.holdLedger);
        return stoppedToolLoopTurn(args.model, true);
      }
      await this.accessControlService.releaseCredit(hold, 'PROVIDER_ERROR');
      throw error;
    }
    if (!response.ok) {
      await this.accessControlService.releaseCredit(hold, 'PROVIDER_ERROR');
      this.logger.error(
        `runOllamaCloudToolLoop: turn=${String(iteration)} ${provider} returned status=${String(response.status)} body=${redactProviderText(response.data)}`,
      );
      throw toProviderHttpFailure({
        status: response.status,
        body: response.data,
        failureCode: providerFailureCode(response.status),
        fallbackMessage: `Cloud provider ${provider} returned status ${String(response.status)}`,
      });
    }
    const toolCalls = response.data.message?.tool_calls ?? [];
    const content = response.data.message?.content ?? '';
    await this.finalizeToolLoopTurn(hold, response.data, args.promptText, content, args.holdLedger);
    this.logger.debug(
      `runOllamaCloudToolLoop: turn=${String(iteration)} contentLen=${String(content.length)} toolCalls=${String(toolCalls.length)}`,
    );
    return { data: response.data, toolCalls, content };
  }

  /** The hold for one agentic turn, or the wrap-up POST that closes the run. */
  private async reserveToolLoopTurn(args: {
    userId: string;
    provider: string;
    model: string;
    baseRequestId: string;
    iteration: number;
    promptText: string;
    initialBody: OllamaChatRequest;
    wrapUp?: boolean;
  }): Promise<PaygHold> {
    const requestedMax =
      args.initialBody.options?.num_predict ??
      computeDefaultMaxTokensForProvider(args.provider, estimateTokensFromText(args.promptText));
    return this.accessControlService.reserveCredit({
      userId: args.userId,
      requestId: `${args.baseRequestId}:turn:${String(args.iteration)}`,
      provider: normalizePaygProvider(args.provider),
      model: args.model,
      surface: PaygSurface.CHAT,
      workflow: args.wrapUp === true ? PAYG_WORKFLOW_TOOL_LOOP_WRAPUP : PAYG_WORKFLOW_TOOL_LOOP,
      promptTokens: estimateTokensFromText(args.promptText),
      cachedPromptTokens: 0,
      requestedMaxOutputTokens: requestedMax,
    });
  }

  /** Settles one turn's hold against that turn's own usage, not the last turn's. */
  private async finalizeToolLoopTurn(
    hold: PaygHold,
    data: OllamaChatResponse | undefined,
    promptText: string,
    completionText: string,
    holdLedger: ToolLoopHoldLedger,
  ): Promise<void> {
    const usage = extractOllamaUsage(data ?? {}, { promptText, completionText });
    const outcome = await this.accessControlService.finalizeCredit(hold, {
      promptTokens: usage.promptTokens,
      completionTokens: usage.completionTokens,
      cachedPromptTokens: usage.cachedPromptTokens,
      reasoningTokens: usage.reasoningTokens,
    });
    if (hold.metered) {
      const settled = settledHoldIds(hold, outcome);
      holdLedger.settled.push(...settled);
      holdLedger.unsettled += settled.length === 0 ? 1 : 0;
    }
  }

  // When the model emitted tool_calls in a turn, echo the assistant
  // message (carrying the tool_calls) back into history, dispatch every
  // tool, then append each result as a `tool` message ready for the next
  // turn's POST. Mutates `messages` and `turns` in place.
  private async advanceToolLoopWithToolCalls(args: {
    messages: OllamaChatMessage[];
    turns: OllamaToolTranscriptTurn[];
    turnContent: string;
    toolCalls: OllamaCloudToolCall[];
    baseUrl: string;
    apiKey: string;
    timeoutMs: number;
    streamThreadId: string | undefined;
    provider: string;
    model: string;
    iteration: number;
    userId: string;
    usageRunId: string;
    crawlRetrieval?: CrawlRetrievalContext;
    context: AssembledContext;
    webBudget: ToolLoopWebBudget;
    stopSignal?: AbortSignal | undefined;
  }): Promise<void> {
    const { messages, turns, turnContent, toolCalls } = args;
    // Decided before this turn's calls run, from what the model was given until now (rule 50 §12).
    const provenAddresses = buildResearchAddressIndex(
      toolLoopProvenance({
        wireMessages: messages,
        storedMessages: args.context.threadMessages,
        crawlPages: args.crawlRetrieval?.pages,
        siteUrl: AppConfig.get().PUBLIC_SITE_URL,
      }),
    );
    const webGate: ToolLoopWebGate = {
      budget: args.webBudget,
      context: args.context,
      toolSources: messages
        .filter((message) => message.role === 'tool')
        .map((message) => message.content),
    };
    messages.push({ role: 'assistant', content: turnContent, tool_calls: toolCalls });
    const toolResults = await this.executeToolCalls({
      toolCalls,
      baseUrl: args.baseUrl,
      apiKey: args.apiKey,
      timeoutMs: args.timeoutMs,
      streamThreadId: args.streamThreadId,
      provider: args.provider,
      model: args.model,
      iteration: args.iteration,
      userId: args.userId,
      usageRunId: args.usageRunId,
      crawlRetrieval: args.crawlRetrieval,
      provenAddresses,
      webGate,
      stopSignal: args.stopSignal,
    });
    for (const entry of toolResults) {
      messages.push({ role: 'tool', content: entry.result, tool_call_id: entry.toolCallId });
      turns.push(entry.transcriptTurn);
    }
    await this.addSearchedVideos(args, toolResults);
  }

  /**
   * A video among a model-called `web_search`'s results is treated like any other search find (ADR-271): read, maybe
   * watched, and given to the model as data after the tool results. Nothing else of the turn is sent twice.
   */
  private async addSearchedVideos(
    args: {
      messages: OllamaChatMessage[];
      context: AssembledContext;
      streamThreadId: string | undefined;
      provider: string;
      model: string;
      stopSignal?: AbortSignal | undefined;
    },
    results: ReadonlyArray<{ result: string; transcriptTurn: OllamaToolTranscriptTurn }>,
  ): Promise<void> {
    const urls = results
      .filter((entry) => entry.transcriptTurn.tool === TOOL_WEB_SEARCH)
      .flatMap((entry) => urlsOfEvidenceBlock(entry.result))
      .filter((url) => !carriesMediaLink(args.context, url));
    if (args.streamThreadId === undefined || isAbortedSignal(args.stopSignal)) {
      return;
    }
    const bare = searchedVideosContext(args.context);
    const question = latestUserTurnText(args.context.threadMessages) ?? '';
    const found = await this.withSearchedVideos(bare, args.streamThreadId, question, urls);
    if (found === bare) {
      return;
    }
    const delivered = await this.withAttachmentDelivery(
      found,
      args.provider,
      args.model,
      undefined,
    );
    const body = this.buildOllamaChatRequestBody(args.model, delivered);
    // A system message in the middle of a conversation is refused by some providers.
    args.messages.push(
      ...body.messages.map((message) =>
        message.role === 'system' ? { ...message, role: 'user' as const } : message,
      ),
    );
  }

  private async withSearchedVideos(
    context: AssembledContext,
    threadId: string,
    question: string,
    urls: readonly string[],
  ): Promise<AssembledContext> {
    if (this.contextGateway === undefined || urls.length === 0) {
      return context;
    }
    return this.contextGateway.withSearchLinks({
      context,
      userId: context.userId,
      threadId,
      question,
      urls,
      settings: undefined,
    });
  }

  // True iff the loop hit the iteration cap AND the model was still
  // emitting tool_calls — i.e. the agent failed to converge on an answer
  // within OLLAMA_TOOL_LOOP_MAX_ITERATIONS turns.
  private toolLoopExhaustedWithPendingCalls(
    iteration: number,
    lastData: OllamaChatResponse | undefined,
    maxIterations: number,
  ): boolean {
    if (iteration < maxIterations || lastData === undefined) {
      return false;
    }
    const stillCalling = (lastData.message?.tool_calls ?? []).length > 0;
    if (stillCalling) {
      this.logger.warn(
        `runOllamaCloudToolLoop: max iterations (${String(maxIterations)}) reached with tool_calls still pending`,
      );
    }
    return stillCalling;
  }

  // Build the final LlmResponse for the agentic loop: resolves visible
  // content (falling back to a cap-reached marker if empty), computes
  // token usage + latency, and attaches the tool-transcript metadata for
  // FE rendering. When `gracefullyWrapped=true`, the lastData carries
  // the synthesized wrap-up answer; otherwise the cap-reached marker is
  // used so the user sees a clear hint rather than empty text.
  private finalizeToolLoopResult(args: {
    provider: string;
    model: string;
    usedFallback: boolean;
    context: AssembledContext;
    startTime: number;
    iteration: number;
    capReached: boolean;
    gracefullyWrapped: boolean;
    turns: OllamaToolTranscriptTurn[];
    lastData: OllamaChatResponse | undefined;
  }): LlmResponse {
    const {
      provider,
      model,
      usedFallback,
      context,
      startTime,
      iteration,
      capReached,
      gracefullyWrapped,
      turns,
      lastData,
    } = args;
    const finalContent = this.resolveFinalToolLoopContent(
      lastData,
      capReached,
      gracefullyWrapped,
      turns.length,
    );
    const promptText = this.buildPromptTextForEstimate(context);
    const usage = extractOllamaUsage(lastData ?? {}, { promptText, completionText: finalContent });
    const latencyMs = Date.now() - startTime;
    const transcript: OllamaToolTranscript = {
      turns,
      iterations: iteration,
      capReached,
      totalDurationMs: latencyMs,
      ...(capReached ? { gracefullyWrapped } : {}),
    };
    this.logger.log(
      `runOllamaCloudToolLoop: completed ${provider}/${model} turns=${String(turns.length)} iterations=${String(iteration)} capReached=${String(capReached)} gracefullyWrapped=${String(gracefullyWrapped)} latencyMs=${String(latencyMs)} contentLen=${String(finalContent.length)}`,
    );
    return {
      content: finalContent,
      provider,
      model,
      ...this.buildTokenUsageFields(usage),
      latencyMs,
      finishReason: lastData?.done_reason ?? (lastData?.done === true ? 'stop' : undefined),
      usedFallback,
      ...(turns.length > 0 ? { toolTranscript: transcript } : {}),
    };
  }

  /**
   * A model's own web call, once the turn may use the web at all and it passes the same vetting and allowance every
   * other model-written query does (ADR-244 amendment). Any other tool name keeps its own answer.
   */
  private async admitModelWebCall(
    call: OllamaCloudToolCall,
    toolName: string,
    userId: string,
    gate: ToolLoopWebGate,
  ): Promise<OllamaCloudToolCall> {
    if (toolName !== TOOL_WEB_SEARCH && toolName !== TOOL_WEB_FETCH) {
      return call;
    }
    if (
      currentLocalOnlyTurn() !== undefined ||
      !(await this.accessControlService.hasResearchAccess(userId))
    ) {
      throw new BusinessException(MODEL_TOOL_WEB_OFF_MESSAGE, 'OLLAMA_TOOL_CALL_FAILED');
    }
    return admitToolLoopWebCall(call, gate);
  }

  /**
   * Resolves one call's result text: `get_crawled_page` from memory (no
   * network, no feature-usage record — the crawl that produced this content
   * was already metered when it ran), everything else via
   * `executeOllamaCloudToolCall`'s proxy to Ollama Cloud's own hosted
   * endpoints. Split out of `executeToolCalls` purely to keep that method
   * under the file's line-count budget; throws exactly like the call it
   * replaces, so the caller's existing catch block is unchanged.
   */
  private async dispatchOneToolCall(
    call: OllamaCloudToolCall,
    toolName: string,
    callId: string,
    args: {
      baseUrl: string;
      apiKey: string;
      timeoutMs: number;
      userId: string;
      usageRunId: string;
      iteration: number;
      crawlRetrieval?: CrawlRetrievalContext;
      provenAddresses: ResearchAddressIndex;
      webGate: ToolLoopWebGate;
      stopSignal?: AbortSignal | undefined;
    },
  ): Promise<string> {
    if (toolName === TOOL_GET_CRAWLED_PAGE) {
      return args.crawlRetrieval === undefined
        ? truncateResult(JSON.stringify({ error: 'No crawled pages are available for this turn.' }))
        : executeGetCrawledPage(call, args.crawlRetrieval);
    }
    if (toolName === TOOL_WEB_FETCH) {
      assertProvenFetchAddress(call, args.provenAddresses);
    }
    const admitted = await this.admitModelWebCall(call, toolName, args.userId, args.webGate);
    if (toolName === TOOL_WEB_FETCH) {
      return executeResearchWebFetch(admitted, {
        userId: args.userId,
        onDispatch: async () =>
          this.accessControlService.recordFeatureUsage(
            args.userId,
            'WEB_FETCH',
            `${args.usageRunId}:${String(args.iteration)}:${callId}`,
          ),
      });
    }
    const hosted = {
      baseUrl: args.baseUrl,
      apiKey: args.apiKey,
      timeoutMs: args.timeoutMs,
      signal: args.stopSignal,
    };
    const recordUsage = async (): Promise<void> =>
      this.accessControlService.recordFeatureUsage(
        args.userId,
        toolName === TOOL_WEB_SEARCH ? 'WEB_SEARCH' : 'WEB_FETCH',
        `${args.usageRunId}:${String(args.iteration)}:${callId}`,
      );
    if (toolName === TOOL_WEB_SEARCH) {
      // The platform's configured providers, all in parallel (ADR-212). The hosted
      // Ollama search is only the fallback inside; usage is recorded once either way.
      return executeResearchWebSearch(admitted, {
        userId: args.userId,
        onDispatch: recordUsage,
        hosted,
      });
    }
    return executeOllamaCloudToolCall(call, { ...hosted, onDispatch: recordUsage });
  }

  // Per-turn dispatcher. A model turn's tool calls are independent of each other (each
  // names its own query or URL and the model sees the results together), so up to
  // RESEARCH_TOOL_CALL_PARALLEL_LIMIT run at once (ADR-212). The returned array is in the
  // model's call order whatever order they finish in, with each call's own id, so the
  // tool messages that follow line up with the calls. A failure is a result (the model
  // sees the error and can recover), never a reason to drop the others. Each invocation
  // tracks its own transcript entry so the FE can show ok/error per call.
  private async executeToolCalls(args: {
    toolCalls: OllamaCloudToolCall[];
    baseUrl: string;
    apiKey: string;
    timeoutMs: number;
    streamThreadId: string | undefined;
    provider: string;
    model: string;
    iteration: number;
    userId: string;
    usageRunId: string;
    crawlRetrieval?: CrawlRetrievalContext;
    provenAddresses: ResearchAddressIndex;
    webGate: ToolLoopWebGate;
    stopSignal?: AbortSignal | undefined;
  }): Promise<
    Array<{ toolCallId: string; result: string; transcriptTurn: OllamaToolTranscriptTurn }>
  > {
    return mapWithConcurrency(args.toolCalls, RESEARCH_TOOL_CALL_PARALLEL_LIMIT, (call, i) =>
      this.executeOneToolCall(call, i, args),
    );
  }

  private async executeOneToolCall(
    call: OllamaCloudToolCall,
    i: number,
    args: {
      baseUrl: string;
      apiKey: string;
      timeoutMs: number;
      streamThreadId: string | undefined;
      iteration: number;
      userId: string;
      usageRunId: string;
      crawlRetrieval?: CrawlRetrievalContext;
      provenAddresses: ResearchAddressIndex;
      webGate: ToolLoopWebGate;
      stopSignal?: AbortSignal | undefined;
    },
  ): Promise<{ toolCallId: string; result: string; transcriptTurn: OllamaToolTranscriptTurn }> {
    const callStart = Date.now();
    const toolName = call.function.name;
    const callId = call.id ?? `${toolName}-${String(args.iteration)}-${String(i)}`;
    this.emitToolLifecycle(
      args.streamThreadId,
      toolName,
      call.function.arguments,
      OllamaToolPhase.STARTED,
    );
    let resultText: string;
    let ok = true;
    let errorMessage: string | undefined;
    try {
      resultText = await this.dispatchOneToolCall(call, toolName, callId, args);
    } catch (error: unknown) {
      ok = false;
      errorMessage = error instanceof Error ? error.message : 'unknown';
      // Surface the error to the model so it can recover (e.g. retry
      // with a different URL). Truncate for safety.
      resultText = truncateResult(JSON.stringify({ error: errorMessage, tool: toolName }));
      this.logger.warn(
        `executeToolCalls: tool=${toolName} call_id=${callId} failed — ${errorMessage}`,
      );
    }
    this.emitToolLifecycle(
      args.streamThreadId,
      toolName,
      call.function.arguments,
      OllamaToolPhase.COMPLETED,
    );
    const transcriptTurn: OllamaToolTranscriptTurn = {
      turn: args.iteration,
      tool: toolName,
      args: call.function.arguments,
      resultPreview: resultText.slice(0, 500),
      durationMs: Date.now() - callStart,
      ok,
      ...(errorMessage === undefined ? {} : { error: errorMessage }),
    };
    return { toolCallId: callId, result: resultText, transcriptTurn };
  }

  private resolveFinalToolLoopContent(
    lastData: OllamaChatResponse | undefined,
    capReached: boolean,
    gracefullyWrapped: boolean,
    turnCount: number,
  ): string {
    const finalContent = lastData?.message?.content ?? '';
    if (finalContent.trim().length > 0) {
      return finalContent;
    }
    // Cap reached AND the wrap-up POST failed (or didn't run) — leave a
    // clear marker so the user knows the assistant ran out of budget
    // before producing a final answer.
    if (capReached && !gracefullyWrapped) {
      const config = AppConfig.get();
      return `The agentic web tool loop exceeded its safety cap (${String(config.OLLAMA_TOOL_LOOP_MAX_ITERATIONS)} turns / ${String(Math.round(config.OLLAMA_TOOL_LOOP_TOTAL_TIMEOUT_MS / 1000))}s) before the model produced a final answer, and the wrap-up synthesis call also failed. ${String(turnCount)} tool call(s) were executed — see the trace below. Please regenerate or shorten the prompt.`;
    }
    return 'The model returned no visible answer. Please regenerate.';
  }

  private emitToolLifecycle(
    threadId: string | undefined,
    toolName: string,
    toolArgs: Record<string, unknown>,
    phase: OllamaToolPhase,
  ): void {
    if (threadId === undefined) {
      return;
    }
    const label = this.buildToolLifecycleLabel(toolName, toolArgs, phase);
    const description = this.buildToolLifecycleDescription(toolName, toolArgs);
    const eventType =
      phase === OllamaToolPhase.STARTED
        ? StreamEventType.TOOL_STARTED
        : StreamEventType.TOOL_COMPLETED;
    const status: VisibleProgressStatus =
      phase === OllamaToolPhase.COMPLETED ? 'completed' : 'active';
    this.chatStreamService.emitProgressStage(threadId, eventType, {
      label,
      description,
      actorType: ProgressActorType.SYSTEM,
      actorName: 'Ollama agentic tools',
      stageId: `ollama-tool:${toolName}:${phase}`,
      status,
    });
  }

  private buildToolLifecycleLabel(
    toolName: string,
    toolArgs: Record<string, unknown>,
    phase: OllamaToolPhase,
  ): string {
    const started = phase === OllamaToolPhase.STARTED;
    if (toolName === TOOL_WEB_SEARCH) {
      return started ? 'Searching the web' : 'Web search complete';
    }
    if (toolName === TOOL_WEB_FETCH) {
      return started ? this.buildWebFetchLabel(toolArgs) : 'Page fetched';
    }
    return started ? `Running tool ${toolName}` : `Tool ${toolName} complete`;
  }

  private buildToolLifecycleDescription(
    toolName: string,
    toolArgs: Record<string, unknown>,
  ): string | undefined {
    if (toolName === TOOL_WEB_SEARCH && typeof toolArgs.query === 'string') {
      return `Query: ${toolArgs.query.slice(0, 120)}`;
    }
    return toolName === TOOL_WEB_FETCH && typeof toolArgs.url === 'string'
      ? `URL: ${toolArgs.url.slice(0, 200)}`
      : undefined;
  }

  private buildWebFetchLabel(toolArgs: Record<string, unknown>): string {
    const url = typeof toolArgs.url === 'string' ? toolArgs.url : '';
    return url.length === 0 ? 'Fetching page' : `Fetching ${url.slice(0, 80)}`;
  }

  private async resolveProviderConfig(provider: string): Promise<ResolvedProviderConfig> {
    this.logger.debug(`resolveProviderConfig: fetching connector config for ${provider}`);
    const connectorConfig = await this.fetchConnectorConfig(provider);
    this.logger.debug(`resolveProviderConfig: connector config received for ${provider}`);
    const providerBaseUrls = PROVIDER_BASE_URLS as Readonly<Record<string, string>>;
    const connectorBaseUrl = connectorConfig.baseUrl?.trim() ?? '';
    const defaultBaseUrl = recordGet(providerBaseUrls, provider) ?? '';
    const baseUrl =
      provider === OLLAMA_CONNECTOR_PROVIDER
        ? this.resolveOllamaConnectorBaseUrl(connectorBaseUrl, defaultBaseUrl)
        : (connectorConfig.baseUrl ?? defaultBaseUrl);

    if (!baseUrl) {
      this.logger.error(`resolveProviderConfig: no base URL for provider ${provider}`);
      throw new BusinessException(
        `No base URL configured for provider ${provider}`,
        'MISSING_PROVIDER_BASE_URL',
      );
    }

    if (!connectorConfig.apiKey) {
      this.logger.error(`resolveProviderConfig: no API key for provider ${provider}`);
      throw new BusinessException(
        `No API key configured for provider ${provider}`,
        'MISSING_PROVIDER_API_KEY',
      );
    }

    this.logger.debug(`resolveProviderConfig: resolved baseUrl=${baseUrl} for ${provider}`);
    return {
      baseUrl,
      apiKey: connectorConfig.apiKey,
      ...(connectorConfig.gatewayHeaders === undefined
        ? {}
        : { gatewayHeaders: connectorConfig.gatewayHeaders }),
      ...(typeof connectorConfig.supportsStreaming === 'boolean'
        ? { supportsStreaming: connectorConfig.supportsStreaming }
        : {}),
    };
  }

  // Translates the admitted Runtime V2 tool catalog for one request shape.
  //
  // The dialect is a property of the request SHAPE we are about to build, not
  // of the provider: an Anthropic model sent through the OpenAI-compatible
  // body speaks the OpenAI tool dialect. Callers therefore pass the dialect of
  // the branch they took rather than letting this derive it from the provider.
  //
  // Deterministic on its inputs, so calling it again in the response parser
  // reproduces exactly the same reverse-lookup table without threading state.
  private resolveNativeToolCatalog(
    provider: string,
    dialect: ProviderToolDialect,
    executionOptions: ExecutionOptions | undefined,
    // Given when a request is being built: some models also cap the tool count.
    model?: string,
  ): TranslatedToolCatalog | undefined {
    const definitions = executionOptions?.toolCatalog;
    if (!definitions || definitions.length === 0) {
      return undefined;
    }
    const config = AppConfig.get();
    if (!config.CHAT_NATIVE_TOOL_CALLING_ENABLED || dialect === ProviderToolDialect.NONE) {
      return undefined;
    }
    // Two independent conditions, both required. The shape dialect says the
    // request body CAN carry tools; the provider table says this provider is
    // known to serve them. An unrecognized provider gets no tools even on an
    // OpenAI-compatible body, because we have no evidence it will not simply
    // reject the field.
    if (resolveToolDialect(provider, true) === ProviderToolDialect.NONE) {
      this.logger.warn(
        `resolveNativeToolCatalog: provider ${provider} has no known native tool surface — falling back to the prompt-JSON lane`,
      );
      return undefined;
    }
    const translated = translateToolCatalog(definitions, dialect);
    // Over budget is not a reason to fail the turn: the prompt-JSON lane can
    // still carry every tool, so the run continues there.
    if (translated.byteSize > config.CHAT_TOOL_CATALOG_MAX_BYTES) {
      this.logger.warn(
        `resolveNativeToolCatalog: catalog is ${String(translated.byteSize)} bytes, over the ${String(config.CHAT_TOOL_CATALOG_MAX_BYTES)} byte budget — falling back to the prompt-JSON lane`,
      );
      return undefined;
    }
    if (
      model !== undefined &&
      translated.specs.length > OPENAI_RESPONSES_MAX_TOOLS &&
      isOpenAiResponsesModel(provider, model)
    ) {
      this.logger.warn(
        `resolveNativeToolCatalog: ${String(translated.specs.length)} tools, over the ${String(OPENAI_RESPONSES_MAX_TOOLS)} that ${model} accepts — falling back to the prompt-JSON lane`,
      );
      return undefined;
    }
    return translated;
  }

  // True when this call is carrying a Runtime V2 tool catalog at all. Used to
  // steer away from request shapes that cannot express our schemas.
  private hasNativeToolCatalog(executionOptions: ExecutionOptions | undefined): boolean {
    return (
      AppConfig.get().CHAT_NATIVE_TOOL_CALLING_ENABLED &&
      (executionOptions?.toolCatalog?.length ?? 0) > 0
    );
  }

  private resolveToolChoiceMode(executionOptions: ExecutionOptions | undefined): ToolChoiceMode {
    return executionOptions?.toolChoice ?? ToolChoiceMode.AUTO;
  }

  // Resolves the requested effort against what this exact model accepts and
  // writes the provider parameter, if any. A downgrade is logged at WARN
  // rather than applied silently: asking for MAX and quietly receiving `low`
  // is indistinguishable from a model that simply reasoned less, and the user
  // paid for the former.
  private resolveEffortForDialect(
    executionOptions: ExecutionOptions | undefined,
    dialect: ProviderToolDialect,
  ): ResolvedEffort | undefined {
    const resolved = resolveExecutionEffort(executionOptions, dialect);
    if (resolved === undefined) {
      return undefined;
    }
    if (isEffortDowngraded(resolved)) {
      this.logger.warn(
        `resolveEffortForDialect: requested ${resolved.requested} resolved to ${resolved.resolvedProfile} (${resolved.resolutionKind}) — ${resolved.warning ?? 'no detail'}`,
      );
    } else if (resolved.warning !== undefined) {
      this.logger.debug(`resolveEffortForDialect: ${resolved.warning}`);
    }
    return resolved;
  }

  // Resolves the requested speed tier. An unavailable tier is logged at WARN
  // and leaves the request at standard service with a 1x multiplier — never a
  // 2x label on a standard run, which would both mislead the user and
  // over-reserve cost for throughput nobody received.
  // Reports what the speed contract granted, with MEASURED throughput attached
  // when the stream actually measured it. Absent when no tier was requested,
  // so ordinary responses are unchanged.
  private buildSpeedReport(
    base: Omit<StreamExecutionInput, 'abortSignal'>,
    result: StreamExecutionResult,
    executionOptions: ExecutionOptions | undefined,
  ): { speed?: ResolvedSpeed } {
    const resolved = resolveExecutionSpeed(
      executionOptions,
      this.speedPathForProtocol(base.protocol),
    );
    if (resolved === undefined) {
      return {};
    }
    const observed = buildObservedSpeed(
      result.finalMetrics?.timeToFirstTokenMs,
      result.finalMetrics?.tokensPerSecond,
      Date.now() - base.startMs,
    );
    return { speed: withObservedSpeed(resolved, observed) };
  }

  private resolveSpeedForLane(
    executionOptions: ExecutionOptions | undefined,
    parameterPath: string | undefined,
  ): ResolvedSpeed | undefined {
    const resolved = resolveExecutionSpeed(executionOptions, parameterPath);
    if (resolved === undefined) {
      return undefined;
    }
    if (isSpeedUnavailable(resolved)) {
      this.logger.warn(
        `resolveSpeedForLane: requested ${resolved.requested} unavailable — running standard at ${String(resolved.resourceMultiplier)}x. ${resolved.warning ?? ''}`,
      );
    }
    return resolved;
  }

  // The temperature to actually send, or undefined to send none.
  //
  // A model that has dropped sampling rejects the whole request rather than
  // ignoring the parameter, so an unsupported temperature has to be left out
  // instead of passed through. Silence would be worse than the 400 it prevents,
  // hence the log line: the answer really is less deterministic than the
  // thread's setting asks for.
  //
  // Three sources say a model rejects it: the static family list, the OpenAI
  // default-only list, and what a provider refusal taught this process
  // (`samplingSupport`, recorded by the chokepoint's one retry).
  private resolveTemperature(
    model: string,
    threadSettings: ThreadSettings | undefined,
    caller: string,
  ): number | undefined {
    const temperature = threadSettings?.temperature;
    if (temperature === null || temperature === undefined) {
      return undefined;
    }
    if (
      modelRejectsSamplingParams(model) ||
      modelRejectsCustomTemperature(model) ||
      this.samplingSupport.rejects(model, SAMPLING_PARAMETER_TEMPERATURE)
    ) {
      this.logger.debug(`${caller}: omitting temperature — ${model} rejects sampling params`);
      return undefined;
    }
    this.logger.debug(`${caller}: applying temperature=${String(temperature)}`);
    return temperature;
  }

  private buildChatRequestBody(
    provider: string,
    model: string,
    context: AssembledContext,
    threadSettings?: ThreadSettings,
    executionOptions?: ExecutionOptions,
  ): OpenAiChatRequest {
    this.logger.debug(`buildChatRequestBody: building request for model=${model}`);
    const messages = this.contextAssembly.buildChatMessages(context);
    const requestMessages =
      executionOptions?.applyShortResponseConstraint === true
        ? [
            {
              role: 'system',
              content: FAST_PATH_RESPONSE_CONSTRAINT,
            },
            ...messages,
          ]
        : messages;
    this.logger.debug(`buildChatRequestBody: built ${String(messages.length)} chat messages`);
    // This builder always emits the OpenAI-compatible shape, so the tool
    // dialect here is unconditionally OPENAI — including for Anthropic models
    // routed through their OpenAI-compatibility surface.
    const toolCatalog = this.resolveNativeToolCatalog(
      provider,
      ProviderToolDialect.OPENAI,
      executionOptions,
      model,
    );
    const requestBody: OpenAiChatRequest = {
      model,
      messages: [
        ...requestMessages,
        ...buildOpenAiToolTurnMessages(
          context.toolTurns ?? [],
          provider,
          isOpenAiResponsesModel(provider, model),
        ),
      ],
      stream: false,
    };

    if (toolCatalog) {
      const choice = resolveToolChoicePayload(
        this.resolveToolChoiceMode(executionOptions),
        ProviderToolDialect.OPENAI,
      );
      requestBody.tools = toOpenAiToolSpecs(toolCatalog.specs);
      requestBody.tool_choice = choice.openAi;
      this.logger.debug(
        `buildChatRequestBody: attached ${String(toolCatalog.specs.length)} native tools (${String(toolCatalog.byteSize)} bytes) toolChoice=${String(choice.openAi)}`,
      );
    }

    const openAiEffort = effortLevelForRequest(
      this.resolveEffortForDialect(executionOptions, ProviderToolDialect.OPENAI),
    );
    if (openAiEffort !== undefined) {
      Object.assign(requestBody, openAiEffortField(provider, openAiEffort));
    }

    const speedTier = speedTierForRequest(
      this.resolveSpeedForLane(executionOptions, SPEED_PATH_OPENAI_SERVICE_TIER),
    );
    if (speedTier !== undefined) {
      requestBody.service_tier = speedTier;
    }

    const temperature = this.resolveTemperature(model, threadSettings, 'buildChatRequestBody');
    if (temperature !== undefined) {
      requestBody.temperature = temperature;
    }

    this.applyOutputCap(requestBody, model, threadSettings, executionOptions);

    return requestBody;
  }

  // The output cap, written to whichever field this model actually accepts.
  //
  // Exactly one of the two is ever set: OpenAI's reasoning families reject
  // `max_tokens` outright, and every older model — plus the other providers
  // served by this same OpenAI-compatible builder — does not know the new name.
  private applyOutputCap(
    requestBody: OpenAiChatRequest,
    model: string,
    threadSettings: ThreadSettings | undefined,
    executionOptions: ExecutionOptions | undefined,
  ): void {
    const cap =
      executionOptions?.maxOutputTokens ??
      (threadSettings?.maxTokens !== null && threadSettings?.maxTokens !== undefined
        ? Math.min(threadSettings.maxTokens, HARD_MAX_OUTPUT_TOKENS)
        : undefined);
    if (cap === undefined) {
      return;
    }
    this.setOutputCap(requestBody, model, cap, 'buildChatRequestBody');
  }

  // The cap as a spreadable field, for bodies built as one literal.
  private outputCapField(
    model: string,
    cap: number,
  ): { max_tokens: number } | { max_completion_tokens: number } {
    return modelRequiresMaxCompletionTokens(model)
      ? { max_completion_tokens: cap }
      : { max_tokens: cap };
  }

  // Writes the cap to the one field this model accepts. Every path that caps
  // output must go through here: setting `max_tokens` directly is how a default
  // silently reintroduced the rejected field after the builder had dropped it.
  private setOutputCap(
    requestBody: OpenAiChatRequest,
    model: string,
    cap: number,
    caller: string,
  ): void {
    if (modelRequiresMaxCompletionTokens(model)) {
      this.logger.debug(`${caller}: applying max_completion_tokens=${String(cap)}`);
      requestBody.max_completion_tokens = cap;
      return;
    }
    this.logger.debug(`${caller}: applying max_tokens=${String(cap)}`);
    requestBody.max_tokens = cap;
  }

  // Slice D — request-body dispatcher used by callCloudProvider. Picks the
  // native Anthropic / Gemini shape when the corresponding feature flag is on
  // and the provider matches; otherwise falls through to the OpenAI-compat
  // shape (which Gemini and OpenAI both accept) or the native Ollama shape
  // for the Cloud Ollama connector.
  private async buildCloudProviderRequestBody(args: {
    provider: string;
    model: string;
    context: AssembledContext;
    apiKey: string;
    threadSettings: ThreadSettings | undefined;
    executionOptions: ExecutionOptions | undefined;
    isOllamaConnector: boolean;
    abortSignal?: AbortSignal;
  }): Promise<CloudProviderRequestBody> {
    const config = AppConfig.get();
    const { provider, model, context, apiKey, threadSettings, executionOptions } = args;
    if (args.isOllamaConnector) {
      return this.buildOllamaChatRequestBody(model, context, threadSettings, executionOptions);
    }
    const carriesTools = this.hasNativeToolCatalog(executionOptions);
    if (this.usesAnthropicNativeTransport(provider, executionOptions)) {
      // F093: the real Messages API, with prompt-cache breakpoints. Only reached
      // for a model an administrator switched caching on for, after the chokepoint
      // sized the PAYG hold for the cache-write premium.
      return this.buildAnthropicMessagesRequestBody(
        model,
        context,
        threadSettings,
        executionOptions,
        false,
        true,
      );
    }
    if (provider === ANTHROPIC_PROVIDER && config.ENABLE_ANTHROPIC_NATIVE_PDF) {
      if (carriesTools) {
        // The Anthropic-native branch posts a Messages-shaped body to
        // `/chat/completions` and parses the reply with parseCloudResponse
        // (OpenAI shape). Attaching Anthropic-shaped tools here would produce
        // `tool_use` blocks that this parser cannot read, so the run would
        // look like a silent no-op. Leaving tools off is the truthful outcome:
        // the drift guard then reports a degraded lane instead of a fake one.
        // The ANTHROPIC dialect is fully implemented and tested in
        // provider-tool-translation.utility.ts, ready for a real Messages-API
        // transport. Note that with ENABLE_ANTHROPIC_NATIVE_PDF off (the
        // default) Anthropic falls through to the OpenAI branch below and DOES
        // get native tools.
        this.logger.warn(
          `buildCloudProviderRequestBody: native tools suppressed for ${provider} — the ENABLE_ANTHROPIC_NATIVE_PDF body shape has no matching tool-call parser`,
        );
      }
      return this.buildAnthropicMessagesRequestBody(
        model,
        context,
        threadSettings,
        executionOptions,
        false,
        false,
      );
    }
    // Gemini's native generateContent shape uses an OpenAPI subset that rejects
    // `additionalProperties` and `maxLength` — which every Runtime V2
    // inputSchema carries. When tools are in play we must take the
    // OpenAI-compatible branch instead, which accepts the schemas verbatim.
    return this.usesGeminiNativeBody(provider, context, executionOptions)
      ? this.buildGeminiNativeRequestBody(
          model,
          context,
          apiKey,
          threadSettings,
          executionOptions,
          args.abortSignal,
        )
      : this.buildChatRequestBody(provider, model, context, threadSettings, executionOptions);
  }

  // Slice D — Anthropic native Messages API body builder. Routes every
  // OpenAI image_url part through transformOpenAiMessagesToAnthropic so PDFs
  // land as `document` blocks (Anthropic's only shape that lets the model
  // actually read PDF bytes) and images land as `image` blocks.
  private buildAnthropicMessagesRequestBody(
    model: string,
    context: AssembledContext,
    threadSettings: ThreadSettings | undefined,
    executionOptions: ExecutionOptions | undefined,
    stream: boolean,
    promptCache: boolean,
  ): AnthropicMessagesRequest {
    // On the cached body the per-turn tail rides at the END of the conversation:
    // anything that differs between turns and sits before the messages would make
    // every message after it a cache miss.
    const { stableContext, systemTail } = this.splitSystemTail(context, promptCache);
    const openAiMessages = this.contextAssembly.buildChatMessages(stableContext);
    const baseMessages = this.applyShortConstraintToOpenAiMessages(
      openAiMessages,
      executionOptions,
    );
    const { system, conversation } = this.partitionAnthropicSystem(baseMessages);
    const shape = transformOpenAiMessagesToAnthropic(
      appendTailToConversation(conversation, systemTail),
    );
    if (shape.pdfCount > 0 || shape.imageCount > 0) {
      this.logger.debug(
        `buildAnthropicMessagesRequestBody: transformed pdfCount=${String(shape.pdfCount)} imageCount=${String(shape.imageCount)} for model=${model}`,
      );
    }
    for (const warning of shape.warnings) {
      this.logger.warn(
        `buildAnthropicMessagesRequestBody: dropped part (reason=${warning.reason}) — ${warning.detail}`,
      );
    }
    const toolTurnMessages = buildAnthropicToolTurnMessages(context.toolTurns ?? []);
    const requestBody: AnthropicMessagesRequest = {
      model,
      messages: [...shape.messages, ...toolTurnMessages],
      stream,
    };
    if (system.length > 0) {
      requestBody.system = system;
    }
    const anthropicTemperature = this.resolveTemperature(
      model,
      threadSettings,
      'buildAnthropicMessagesRequestBody',
    );
    if (anthropicTemperature !== undefined) {
      requestBody.temperature = anthropicTemperature;
    }
    const resolvedMaxTokens = this.resolveBoundedMaxTokens(threadSettings, executionOptions);
    if (resolvedMaxTokens !== undefined) {
      requestBody.max_tokens = resolvedMaxTokens;
    } else if (toolTurnMessages.length > 0) {
      // Anthropic rejects any Messages request that omits max_tokens, and a
      // tool-loop continuation must never be the request that discovers this.
      requestBody.max_tokens = ANTHROPIC_TOOL_DEFAULT_MAX_TOKENS;
    } else if (promptCache) {
      // The real Messages endpoint REQUIRES max_tokens. Same default the PAYG
      // hold was sized on, so what is sent is what was reserved.
      requestBody.max_tokens = computeDefaultMaxTokensForProvider(
        ANTHROPIC_PROVIDER,
        this.estimatePromptTokens(context),
      );
    }
    if (promptCache) {
      this.attachAnthropicTools(requestBody, executionOptions);
    }
    const anthropicEffort = effortLevelForRequest(
      this.resolveEffortForDialect(executionOptions, ProviderToolDialect.ANTHROPIC),
    );
    if (anthropicEffort !== undefined) {
      requestBody.output_config = { effort: anthropicEffort };
    }
    const anthropicSpeed = speedTierForRequest(
      this.resolveSpeedForLane(executionOptions, SPEED_PATH_ANTHROPIC_SPEED),
    );
    if (anthropicSpeed !== undefined) {
      requestBody.speed = anthropicSpeed;
    }
    // F093: the one insertion point for Anthropic prompt-cache breakpoints, and
    // only for the cached native transport: the legacy flag-gated body above has
    // no reader for cache usage, so a breakpoint there would be an unbilled write.
    return promptCache ? applyAnthropicPromptCache(requestBody) : requestBody;
  }

  // Tokens a cached native call carries that the text estimate cannot see: the
  // tool catalog and the tool-result history. Zero for any other call.
  private cachedToolCatalogTokens(
    provider: string,
    executionOptions: ExecutionOptions | undefined,
    context: AssembledContext,
  ): number {
    if (executionOptions?.anthropicPromptCache !== true) {
      return 0;
    }
    const toolCatalog = this.resolveNativeToolCatalog(
      provider,
      ProviderToolDialect.ANTHROPIC,
      executionOptions,
    );
    if (toolCatalog === undefined) {
      return 0;
    }
    // JSON (braces, quotes, enums) tokenizes near 2.5 bytes per token, not the
    // four of prose, and a short hold is absorbed by the platform. The margin
    // covers the tool-use system prompt Anthropic adds when tools are sent.
    const catalogTokens = Math.ceil(toolCatalog.byteSize / CACHED_JSON_BYTES_PER_TOKEN);
    const toolTurnTokens = Math.ceil(
      Buffer.byteLength(JSON.stringify(context.toolTurns ?? [])) / CACHED_JSON_BYTES_PER_TOKEN,
    );
    return catalogTokens + toolTurnTokens + CACHED_TOOL_PROMPT_MARGIN_TOKENS;
  }

  // The Runtime tool catalog on the cached native body, in Anthropic's shape. The
  // tools sit first in the cached prefix (tools, system, messages), so the
  // system breakpoint covers them: every turn of a run reads them from cache.
  private attachAnthropicTools(
    requestBody: AnthropicMessagesRequest,
    executionOptions: ExecutionOptions | undefined,
  ): void {
    const toolCatalog = this.resolveNativeToolCatalog(
      ANTHROPIC_PROVIDER,
      ProviderToolDialect.ANTHROPIC,
      executionOptions,
    );
    if (!toolCatalog) {
      return;
    }
    const choice = resolveToolChoicePayload(
      this.resolveToolChoiceMode(executionOptions),
      ProviderToolDialect.ANTHROPIC,
    );
    requestBody.tools = toAnthropicToolSpecs(toolCatalog.specs);
    requestBody.tool_choice = choice.anthropic;
    this.logger.debug(
      `buildAnthropicMessagesRequestBody: attached ${String(toolCatalog.specs.length)} native tools (${String(toolCatalog.byteSize)} bytes)`,
    );
  }

  // F093: true when this call goes to Anthropic's own Messages endpoint. Set by
  // the chokepoints (applyPromptCaching), never by the provider name alone.
  private usesAnthropicNativeTransport(
    provider: string,
    executionOptions: ExecutionOptions | undefined,
  ): boolean {
    return provider === ANTHROPIC_PROVIDER && executionOptions?.anthropicPromptCache === true;
  }

  // Buffered Messages API response -> LlmResponse. Usage goes through the shared
  // extractAnthropicUsage, which reassembles the prompt total (input_tokens
  // EXCLUDES both cache counters) and carries the cache WRITE separately.
  private parseAnthropicMessagesResponse(
    data: AnthropicMessagesResponse,
    provider: string,
    model: string,
    startTime: number,
    usedFallback: boolean,
    promptText: string,
    executionOptions?: ExecutionOptions,
  ): LlmResponse {
    const message = readAnthropicMessageContent(data);
    if (!message.hasContent) {
      this.logger.error(`parseAnthropicMessagesResponse: ${provider} returned no content`);
      throw new BusinessException(
        `Cloud provider ${provider} returned no content`,
        'CLOUD_PROVIDER_EMPTY_RESPONSE',
      );
    }
    const usage = extractAnthropicUsage(data, { promptText, completionText: message.text });
    this.logger.debug(
      `parseAnthropicMessagesResponse: inputTokens=${String(usage.promptTokens)} cacheRead=${String(usage.cachedPromptTokens)} cacheWrite=${String(usage.cacheCreationPromptTokens ?? 0)} outputTokens=${String(usage.completionTokens)}`,
    );
    // The content blocks go through as they came: normalizeToolCalls keeps the
    // `tool_use` ones and reverse-maps them onto Runtime tool identity.
    const toolCalls = this.extractNativeToolCalls(
      data.content,
      provider,
      ProviderToolDialect.ANTHROPIC,
      executionOptions,
    );
    return {
      content: message.text,
      provider,
      model,
      ...this.buildTokenUsageFields(usage),
      latencyMs: Date.now() - startTime,
      finishReason: message.finishReason,
      usedFallback,
      ...(message.reasoning.trim().length > 0 ? { reasoning: message.reasoning } : {}),
      ...(toolCalls.length > 0
        ? { toolCalls, finishedForTools: message.finishReason === OPENAI_TOOL_CALLS_FINISH_REASON }
        : {}),
    };
  }

  private toolDialectForProtocol(protocol: AiStreamProtocol): ProviderToolDialect {
    if (protocol === AiStreamProtocol.OLLAMA_NDJSON) {
      return ProviderToolDialect.OLLAMA;
    }
    return protocol === AiStreamProtocol.ANTHROPIC_SSE
      ? ProviderToolDialect.ANTHROPIC
      : ProviderToolDialect.OPENAI;
  }

  private speedPathForProtocol(protocol: AiStreamProtocol): string | undefined {
    if (protocol === AiStreamProtocol.OLLAMA_NDJSON) {
      return undefined;
    }
    return protocol === AiStreamProtocol.ANTHROPIC_SSE
      ? SPEED_PATH_ANTHROPIC_SPEED
      : SPEED_PATH_OPENAI_SERVICE_TIER;
  }

  private buildAnthropicNativeStreamingBody(
    model: string,
    context: AssembledContext,
    threadSettings: ThreadSettings | undefined,
    executionOptions: ExecutionOptions | undefined,
  ): AnthropicMessagesRequest {
    return this.buildAnthropicMessagesRequestBody(
      model,
      context,
      threadSettings,
      executionOptions,
      true,
      false,
    );
  }

  // Only the cached body moves the tail to the end of the conversation; any other
  // body keeps it as the last part of the one system message.
  private splitSystemTail(
    context: AssembledContext,
    promptCache: boolean,
  ): { stableContext: AssembledContext; systemTail: string } {
    const systemTail = promptCache ? (context.systemPromptTail ?? '') : '';
    return systemTail.length > 0
      ? { stableContext: { ...context, systemPromptTail: null }, systemTail }
      : { stableContext: context, systemTail: '' };
  }

  private partitionAnthropicSystem(messages: OpenAiChatMessage[]): {
    system: string;
    conversation: OpenAiChatMessage[];
  } {
    const systemTexts: string[] = [];
    const conversation: OpenAiChatMessage[] = [];
    for (const message of messages) {
      if (message.role.toLowerCase() === 'system') {
        const text =
          typeof message.content === 'string'
            ? message.content
            : message.content
                .filter((p): p is { type: 'text'; text: string } => p.type === 'text')
                .map((p) => p.text)
                .join('\n');
        if (text.length > 0) {
          systemTexts.push(text);
        }
        continue;
      }
      conversation.push(message);
    }
    return { system: systemTexts.join('\n'), conversation };
  }

  private applyShortConstraintToOpenAiMessages(
    messages: OpenAiChatMessage[],
    executionOptions: ExecutionOptions | undefined,
  ): OpenAiChatMessage[] {
    return executionOptions?.applyShortResponseConstraint !== true
      ? messages
      : [{ role: 'system', content: FAST_PATH_RESPONSE_CONSTRAINT }, ...messages];
  }

  private resolveBoundedMaxTokens(
    threadSettings: ThreadSettings | undefined,
    executionOptions: ExecutionOptions | undefined,
  ): number | undefined {
    if (executionOptions?.maxOutputTokens !== undefined) {
      return executionOptions.maxOutputTokens;
    }
    return threadSettings?.maxTokens !== null && threadSettings?.maxTokens !== undefined
      ? Math.min(threadSettings.maxTokens, HARD_MAX_OUTPUT_TOKENS)
      : undefined;
  }

  // Slice D — Gemini native generateContent body builder. Routes every
  // OpenAI image_url part through buildGeminiRequestBody, uploading large
  // payloads to the Files API via GeminiFilesApiManager and inlining the
  // rest as base64. Upload failures propagate so oversized data is never
  // copied back into an invalid inline request.
  private async buildGeminiNativeRequestBody(
    model: string,
    context: AssembledContext,
    apiKey: string,
    threadSettings: ThreadSettings | undefined,
    executionOptions: ExecutionOptions | undefined,
    abortSignal?: AbortSignal,
  ): Promise<GeminiNativeChatRequest> {
    const config = AppConfig.get();
    const openAiMessages = this.contextAssembly.buildGeminiChatMessages(context);
    const baseMessages = this.applyShortConstraintToOpenAiMessages(
      openAiMessages,
      executionOptions,
    );
    const fileUploadFn = this.buildGeminiFileUploadFn(context, apiKey, abortSignal);
    const shape = await buildGeminiRequestBody(
      baseMessages,
      fileUploadFn,
      config.GEMINI_FILES_API_SIZE_THRESHOLD_BYTES,
    );
    if (shape.fileDataCount > 0 || shape.inlineCount > 0) {
      this.logger.debug(
        `buildGeminiNativeRequestBody: parts inline=${String(shape.inlineCount)} file_data=${String(shape.fileDataCount)} for model=${model}`,
      );
    }
    for (const warning of shape.warnings) {
      this.logger.warn(
        `buildGeminiNativeRequestBody: part warning (reason=${warning.reason}) — ${warning.detail}`,
      );
    }
    const requestBody: GeminiNativeChatRequest = {
      contents: shape.body.contents,
    };
    if (shape.body.systemInstruction !== undefined) {
      requestBody.systemInstruction = shape.body.systemInstruction;
    }
    const temperature = this.resolveTemperature(
      model,
      threadSettings,
      'buildGeminiNativeRequestBody',
    );
    const maxOutputTokens = this.resolveBoundedMaxTokens(threadSettings, executionOptions);
    if (temperature !== undefined || maxOutputTokens !== undefined) {
      requestBody.generationConfig = {
        ...(temperature !== undefined ? { temperature } : {}),
        ...(maxOutputTokens !== undefined ? { maxOutputTokens } : {}),
      };
    }
    return requestBody;
  }

  // Builds the per-attachment upload function the Gemini request builder
  // invokes for each large `image_url` part. We look up the matching file
  // from the assembled context (matching by base64 content) so we can pass
  // its `id` as the cache key — same attachment across compare lanes is
  // uploaded once.
  private buildGeminiFileUploadFn(
    context: AssembledContext,
    apiKey: string,
    abortSignal?: AbortSignal,
  ): GeminiFileUploadFn {
    const manager = this.geminiFilesApiManager;
    return async (data: Buffer, mimeType: string): Promise<string> => {
      const fileId = this.resolveGeminiFileIdForUpload(context, data, mimeType);
      return manager.getCachedOrUpload(fileId, data, mimeType, apiKey, abortSignal);
    };
  }

  private resolveGeminiFileIdForUpload(
    context: AssembledContext,
    data: Buffer,
    mimeType: string,
  ): string {
    const base64 = data.toString('base64');
    for (const file of context.fileContents) {
      if (file.mimeType === mimeType && file.content === base64) {
        return file.id;
      }
    }
    // Fall back to a content-derived id so identical bytes still dedupe in
    // the cache even when the file is not in `context.fileContents` (e.g.
    // synthesised image_url from a tool call).
    return `inline:${mimeType}:${base64.length}:${base64.slice(0, 16)}`;
  }

  private buildOllamaChatRequestBody(
    model: string,
    context: AssembledContext,
    threadSettings?: ThreadSettings,
    executionOptions?: ExecutionOptions,
  ): OllamaChatRequest {
    const openAiMessages = this.contextAssembly.buildChatMessages(context);
    const shape = transformOpenAiMessagesToOllama(openAiMessages);
    if (shape.imageCount > 0) {
      this.logger.debug(
        `buildOllamaChatRequestBody: transformed ${String(shape.imageCount)} image part(s) to native Ollama images[] for model=${model}`,
      );
    }
    for (const warning of shape.warnings) {
      this.logger.warn(
        `buildOllamaChatRequestBody: dropped image (reason=${warning.reason}) — ${warning.detail}`,
      );
    }
    const requestBody: OllamaChatRequest = {
      model: this.normalizeCloudOllamaModel(model),
      messages: [...shape.messages, ...buildOllamaToolTurnMessages(context.toolTurns ?? [])],
      stream: false,
    };

    const ollamaTemperature = this.resolveTemperature(
      model,
      threadSettings,
      'buildOllamaChatRequestBody',
    );
    if (ollamaTemperature !== undefined) {
      requestBody.options = {
        ...(requestBody.options ?? {}),
        temperature: ollamaTemperature,
      };
    }

    const explicitMaxOutputTokens =
      executionOptions?.maxOutputTokens ??
      (threadSettings?.maxTokens !== null && threadSettings?.maxTokens !== undefined
        ? Math.min(threadSettings.maxTokens, HARD_MAX_OUTPUT_TOKENS)
        : undefined);

    // Defensive default: when neither the user nor the thread settings supply a
    // cap, Ollama Cloud's server-side default for num_predict is ~256, which
    // truncates non-trivial answers (bug 2026-05-31: Ollama Cloud Connector
    // returning ~750 chars for long prompts). Compute a sensible ctx-aware
    // default so the model isn't capped by the server side default.
    //
    // Bug-hunt 2026-05-31, Fix 4 — this builder is only invoked for the
    // Ollama *Cloud* connector (isOllamaConnector path), so we use the
    // OLLAMA_CONNECTOR_PROVIDER baseline (32_768) here. The local-Ollama
    // path goes through buildOllamaRequest, not this method.
    const promptTokensEstimate = estimateTokensFromText(
      shape.messages.map((m) => (typeof m.content === 'string' ? m.content : '')).join('\n'),
    );
    const numPredict =
      explicitMaxOutputTokens ??
      Math.min(
        computeDefaultMaxTokensForProvider(OLLAMA_CONNECTOR_PROVIDER, promptTokensEstimate),
        HARD_MAX_OUTPUT_TOKENS,
      );

    requestBody.options = {
      ...(requestBody.options ?? {}),
      num_predict: numPredict,
    };

    // Native Ollama tool descriptors. The model decides whether to call them;
    // non-agentic models ignore the field. This service is responsible for
    // executing the emitted tool_calls — for Runtime V2 that execution happens
    // client-side in the extension, across the SSE hop.
    //
    // Until now this comment promised an assignment that the code never made
    // (removed in 9c4106e2, comment left behind), which is why no model on
    // this lane has ever been offered a tool. The assignment below is that
    // promise, kept.
    //
    // Native Ollama `/api/chat` has no forced-tool-choice field, so
    // ToolChoiceMode.REQUIRED cannot be expressed here — resolveToolChoicePayload
    // reports that as `degraded` rather than silently pretending it applied.
    const toolCatalog = this.resolveNativeToolCatalog(
      OLLAMA_CONNECTOR_PROVIDER,
      ProviderToolDialect.OLLAMA,
      executionOptions,
    );
    if (toolCatalog) {
      const choice = resolveToolChoicePayload(
        this.resolveToolChoiceMode(executionOptions),
        ProviderToolDialect.OLLAMA,
      );
      requestBody.tools = toOpenAiToolSpecs(toolCatalog.specs);
      this.logger.debug(
        `buildOllamaChatRequestBody: attached ${String(toolCatalog.specs.length)} native tools (${String(toolCatalog.byteSize)} bytes) toolChoiceDegraded=${String(choice.degraded)}`,
      );
    }

    requestBody.think = this.resolveOllamaThink(executionOptions);

    return requestBody;
  }

  // Native Ollama exposes reasoning as `think`. When the capability registry
  // has proven level values for this model the resolver returns a level
  // instead, and the level lane is not expressible here — so only the
  // boolean form is applied, and the resolver's own warning records that
  // intermediate levels are indistinguishable on this lane.
  //
  // Off unless the caller asked for reasoning, mirroring the local lane which
  // made the same choice for the same reason. Left to think by default a
  // reasoning model spends the entire turn in `thinking` and returns empty
  // `content`: kimi-k2.7-code answered with 148 tokens of reasoning,
  // done_reason "stop", and nothing to show the user, which surfaced as
  // CLOUD_PROVIDER_EMPTY_RESPONSE and killed the run.
  private resolveOllamaThink(executionOptions: ExecutionOptions | undefined): boolean {
    const ollamaEffort = this.resolveEffortForDialect(executionOptions, ProviderToolDialect.OLLAMA);
    return effortFlagForRequest(ollamaEffort) ?? false;
  }

  private parseGeminiResponse(
    data: GeminiGenerateContentResponse,
    provider: string,
    model: string,
    startTime: number,
    usedFallback: boolean,
    promptText?: string,
  ): LlmResponse {
    const firstCandidate = data.candidates?.at(0);
    const responseContent = (firstCandidate?.content?.parts ?? [])
      .map((part) => part.text ?? '')
      .join('');
    if (responseContent.trim().length === 0) {
      throw new BusinessException(
        `Cloud provider ${provider} returned no candidate content`,
        'CLOUD_PROVIDER_EMPTY_RESPONSE',
      );
    }
    const usage = extractGeminiUsage(data, {
      promptText,
      completionText: responseContent,
    });
    const finishReason =
      firstCandidate?.finishReason === 'MAX_TOKENS'
        ? 'length'
        : firstCandidate?.finishReason?.toLowerCase();
    return {
      content: responseContent,
      provider,
      model,
      ...this.buildTokenUsageFields(usage),
      latencyMs: Date.now() - startTime,
      finishReason,
      usedFallback,
    };
  }

  private parseCloudResponse(
    data: OpenAiChatResponse,
    provider: string,
    model: string,
    startTime: number,
    usedFallback: boolean,
    promptText?: string,
    executionOptions?: ExecutionOptions,
  ): LlmResponse {
    this.logger.debug(`parseCloudResponse: parsing response from ${provider}/${model}`);
    const latencyMs = Date.now() - startTime;
    const firstChoice = data.choices[0];

    const message = firstChoice?.message;

    if (!firstChoice || !message) {
      this.logger.error(
        `parseCloudResponse: ${provider} returned no message, finishReason=${firstChoice?.finish_reason ?? 'no choice'}`,
      );
      throw new BusinessException(
        `Cloud provider ${provider} returned no message`,
        'CLOUD_PROVIDER_EMPTY_RESPONSE',
      );
    }

    this.logger.debug(
      `parseCloudResponse: finishReason=${firstChoice.finish_reason} choiceCount=${String(data.choices.length)}`,
    );
    const responseContent = typeof message.content === 'string' ? message.content : '';
    // Feature 2 — fill any missing native usage from a CHAR_DIV_4 estimate so
    // every cloud / llama.cpp call yields a complete, tagged TokenUsage. The
    // extractor prefers native counts and only estimates the missing side.
    const usage = extractOpenAiCompatibleUsage(data, {
      promptText,
      completionText: responseContent,
    });
    this.logger.debug(
      `parseCloudResponse: responseContentLen=${String(responseContent.length)} inputTokens=${String(usage.promptTokens)} outputTokens=${String(usage.completionTokens)} tokenSource=${usage.source}`,
    );

    const toolCalls = this.extractNativeToolCalls(
      message.tool_calls,
      provider,
      ProviderToolDialect.OPENAI,
      executionOptions,
    );

    const hidden = unreportedOutputTokens(data);

    return {
      content: responseContent,
      provider,
      model,
      ...this.buildTokenUsageFields(usage),
      ...(hidden === 0 ? {} : { unreportedOutputTokens: hidden }),
      latencyMs,
      finishReason: firstChoice.finish_reason,
      usedFallback,
      ...(toolCalls.length > 0
        ? {
            toolCalls,
            finishedForTools: firstChoice.finish_reason === OPENAI_TOOL_CALLS_FINISH_REASON,
          }
        : {}),
    };
  }

  // Reverse-maps provider tool calls onto Runtime tool identity. Rebuilding the
  // catalog here is intentional: translateToolCatalog is deterministic, so the
  // lookup is byte-identical to the one used to build the request, with no run
  // state threaded through the request/response boundary.
  private extractNativeToolCalls(
    raw: unknown,
    provider: string,
    dialect: ProviderToolDialect,
    executionOptions: ExecutionOptions | undefined,
  ): readonly NormalizedToolCall[] {
    const toolCatalog = this.resolveNativeToolCatalog(provider, dialect, executionOptions);
    if (!toolCatalog) {
      return [];
    }
    const calls = normalizeToolCalls(raw, dialect, toolCatalog.lookup);
    if (calls.length > 0) {
      this.logger.debug(
        `extractNativeToolCalls: ${String(calls.length)} native tool call(s) — ${calls.map((call) => `${call.toolName}/${call.operation}`).join(', ')}`,
      );
    }
    return calls;
  }

  private parseOllamaChatResponse(
    data: OllamaChatResponse,
    provider: string,
    model: string,
    startTime: number,
    usedFallback: boolean,
    promptText?: string,
    executionOptions?: ExecutionOptions,
  ): LlmResponse {
    const latencyMs = Date.now() - startTime;
    // Reasoning never rides in the answer. It arrives two ways: Ollama's
    // `message.thinking` field, and inline — including GLM's bare `</think>`
    // with no opening tag (prod 2026-09-25, glm-5.3), which the stream
    // scanner cannot see. Both go to `reasoning`, the "Model reasoning" panel.
    const { content: responseContent, reasoning } = splitOllamaMessageReasoning(data.message);
    const toolCalls = this.extractNativeToolCalls(
      data.message?.tool_calls,
      provider,
      ProviderToolDialect.OLLAMA,
      executionOptions,
    );

    // A native tool-call turn legitimately carries EMPTY content — the model
    // is asking for a tool, not answering. Treating that as an empty response
    // is what produced the terminal "Cloud provider OLLAMA returned no message
    // content" failure, so the emptiness check must consider tool calls too.
    if (responseContent.trim().length === 0 && toolCalls.length === 0) {
      // Bounded shape only — never the text itself. A reasoning model that
      // spends the turn thinking and answers nothing is a different fault from
      // a provider that returned an empty envelope, and the two were
      // indistinguishable in the logs.
      const thinkingLength = reasoning.length;
      // promptEvalCount separates the two ways this can happen, which read
      // identically without it: a positive count means the provider did read
      // our prompt and the model chose to say nothing, while zero alongside
      // doneReason=load means it never evaluated a prompt at all — the request
      // reached it as a bare model load.
      this.logger.warn(
        `callCloudProvider: ${provider}/${model} returned no content ` +
          `(thinkingChars=${String(thinkingLength)} doneReason=${data.done_reason ?? 'none'} ` +
          `evalCount=${String(data.eval_count ?? 0)} ` +
          `promptEvalCount=${String(data.prompt_eval_count ?? 0)})`,
      );
      throw new BusinessException(
        thinkingLength > 0
          ? `Model ${model} reasoned but produced no answer. Retry, or choose a model that returns a direct answer.`
          : `Cloud provider ${provider} returned no message content`,
        'CLOUD_PROVIDER_EMPTY_RESPONSE',
      );
    }

    // Feature 2 — native Ollama chat reports prompt_eval_count / eval_count;
    // estimate the missing side from text when either is absent.
    const usage = extractOllamaUsage(data, { promptText, completionText: responseContent });

    return {
      content: responseContent,
      provider,
      model,
      ...this.buildTokenUsageFields(usage),
      latencyMs,
      finishReason: data.done_reason ?? (data.done ? 'stop' : undefined),
      usedFallback,
      ...(reasoning.length > 0 ? { reasoning } : {}),
      ...(toolCalls.length > 0 ? { toolCalls, finishedForTools: true } : {}),
    };
  }

  // Feature 2 — best-effort prompt text used ONLY to estimate prompt tokens
  // when the provider omits native usage. Reuses the same prompt assembly the
  // request used so the estimate tracks the real input size. Never throws; on
  // any failure it falls back to the last user message so a missing estimate
  // never blocks a response.
  private buildPromptTextForEstimate(context: AssembledContext): string {
    try {
      return this.contextAssembly.buildPromptString(context);
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : 'unknown';
      this.logger.warn(`buildPromptTextForEstimate: falling back to user prompt — ${msg}`);
      return this.extractUserPrompt(context);
    }
  }

  // Feature 2 — maps a shared TokenUsage onto the LlmResponse token fields.
  // Never throws; always yields complete input/output counts plus the
  // estimated flag and NATIVE/ESTIMATED/MIXED source tag.
  private buildTokenUsageFields(usage: TokenUsage): {
    inputTokens: number;
    outputTokens: number;
    cachedPromptTokens: number;
    cacheCreationPromptTokens?: number;
    audioPromptTokens?: number;
    cachedAudioPromptTokens?: number;
    reasoningTokens: number;
    tokenEstimated: boolean;
    tokenSource: TokenUsageSource;
  } {
    return {
      inputTokens: usage.promptTokens,
      outputTokens: usage.completionTokens,
      // Carried onto every buffered response so the PAYG finalize reconciles on
      // the real price split rather than at the full input rate with zero
      // reasoning. The shared extractors already clamp each sub-count to the
      // side it belongs to, so these can never exceed their parent.
      cachedPromptTokens: usage.cachedPromptTokens,
      // F093: omitted unless positive, so every non-Anthropic response keeps its shape.
      ...(usage.cacheCreationPromptTokens === undefined
        ? {}
        : { cacheCreationPromptTokens: usage.cacheCreationPromptTokens }),
      ...audioUsageOf(usage),
      reasoningTokens: usage.reasoningTokens,
      tokenEstimated: usage.estimated,
      tokenSource: usage.source,
    };
  }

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
    };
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
      // A refused mask is the user's to fix: a translated notice, not a failure.
      this.logger.warn(`callImageService: mask refused code=${maskRefusal} user=${userId}`);
      return imageMaskRefusalResponse(maskRefusal, provider, model, startTime, usedFallback);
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

  private async callImageService(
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
    this.logger.debug('callImageService: extracting last user message for prompt');
    const lastUserMsg = [...context.threadMessages].reverse().find((m) => m.role === 'USER');
    // The user's own words, plus any quoted text they asked about (ADR-131).
    // Kept on the generation row as `originalPrompt` whenever the prompt sent
    // upstream differs (pack §79).
    const originalPrompt = latestUserTurnText(context.threadMessages) ?? 'generate an image';
    this.logger.debug(`callImageService: base prompt length=${String(originalPrompt.length)}`);

    const reference = await this.prepareImageReference(originalPrompt, context);
    const { referenceImageBase64, referenceImageMimeType, referenceFileId } = reference;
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

  private async callFileGenerationService(
    context: AssembledContext,
    startTime: number,
    usedFallback: boolean,
    threadSettings?: ThreadSettings,
    fileWriters?: FileContentCandidateOptions,
  ): Promise<LlmResponse> {
    this.logger.log(
      `callFileGenerationService: starting file generation writer=${fileWriters?.preferred ? `${fileWriters.preferred.provider}/${fileWriters.preferred.model}` : 'list'} localOnly=${String(fileWriters?.localOnly === true)}`,
    );
    const prompt = latestUserTurnText(context.threadMessages) ?? 'generate a file';
    // The routed intent's format first (ADR-218): the keyword list misses most languages.
    const format = fileWriters?.format ?? detectRequestedFileFormat(prompt);
    this.logger.debug(
      `callFileGenerationService: prompt length=${String(prompt.length)} format=${format}`,
    );
    // Checked before the model writes anything, so a refusal costs no tokens.
    const reservation = await this.accessControlService.reserveFeature(
      context.userId,
      'FILE_GENERATION',
      randomUUID(),
    );
    if (!reservation.allowed) {
      this.logger.warn(
        `callFileGenerationService: file allowance used user=${context.userId} used=${String(reservation.used)} limit=${String(reservation.limit)}`,
      );
      return fileLimitResponse(reservation, startTime, usedFallback);
    }
    let contentResponse: LlmResponse;
    let contentFallbackUsed: boolean;
    let generationId: string;
    try {
      ({ contentResponse, contentFallbackUsed } = await this.runFileContentPhase(
        context,
        format,
        startTime,
        usedFallback,
        threadSettings,
        fileWriters,
      ));
      if (contentResponse.finishReason === 'cancelled') {
        // Stopped while the text was written: no file is made and the allowance goes back.
        await this.accessControlService.settleFeature(reservation.reservationId, 'RELEASE');
        return {
          content: '',
          provider: FILE_GENERATION_PROVIDER,
          model: 'auto',
          latencyMs: Date.now() - startTime,
          finishReason: 'cancelled',
          usedFallback: usedFallback || contentFallbackUsed,
        };
      }
      const fileContent = unwrapWholeCodeFence(
        stripWriterReasoning(contentResponse.content),
        format,
      );
      generationId = await this.dispatchFileGeneration(
        prompt,
        fileContent,
        format,
        contentResponse,
        context.userId,
      );
    } catch (error) {
      await this.accessControlService.settleFeature(reservation.reservationId, 'RELEASE');
      throw error;
    }
    await this.accessControlService.settleFeature(reservation.reservationId, 'CONSUME');
    const latencyMs = Date.now() - startTime;
    this.logger.log(
      `callFileGenerationService: completed format=${format} generationId=${generationId} latencyMs=${String(latencyMs)}`,
    );
    return {
      content: `Generating ${format.toLowerCase()} file...`,
      provider: FILE_GENERATION_PROVIDER,
      model: 'auto',
      latencyMs,
      finishReason: 'stop',
      usedFallback: usedFallback || contentFallbackUsed,
      fileGenerationId: generationId,
    };
  }

  private async runFileContentPhase(
    context: AssembledContext,
    format: string,
    startTime: number,
    usedFallback: boolean,
    threadSettings: ThreadSettings | undefined,
    fileWriters: FileContentCandidateOptions | undefined,
  ): Promise<{ contentResponse: LlmResponse; contentFallbackUsed: boolean }> {
    const fileExecutionOptions = this.buildFileGenerationExecutionOptions(threadSettings);
    const fileContext: AssembledContext = {
      ...context,
      systemPrompt: fileWriterSystemPrompt(format),
      memories: fileWriterMemories(context.memories, format),
    };
    const contentCandidates = await this.buildFileContentProviderCandidates(fileWriters);
    let contentResponse: LlmResponse | null = null;
    let contentFallbackUsed = false;
    let lastContentError: unknown = null;
    for (let index = 0; index < contentCandidates.length; index++) {
      const candidate = contentCandidates.at(index);
      if (!candidate) continue;
      this.logger.debug(
        `runFileContentPhase: trying content provider ${String(index + 1)}/${String(contentCandidates.length)} - ${candidate.provider}/${candidate.model}`,
      );
      try {
        contentResponse = await this.callProvider(
          candidate.provider,
          candidate.model,
          fileContext,
          startTime,
          usedFallback || index > 0,
          threadSettings,
          'AUTO',
          fileExecutionOptions,
          TokenLedgerContext.FILE_GENERATION,
          { surface: PaygSurface.FILE_GENERATION, workflow: PAYG_WORKFLOW_FILE_CONTENT },
        );
        contentFallbackUsed = index > 0;
        break;
      } catch (error: unknown) {
        // Refusing for lack of credit is not a provider fault, and the next
        // candidate will be refused for exactly the same reason. Trying all of
        // them turns one 402 into N pointless round-trips and buries the real
        // cause behind whichever candidate happened to be last.
        if (this.isPaygRefusal(error)) {
          throw error;
        }
        lastContentError = error;
        const errorMessage = error instanceof Error ? error.message : 'Unknown error';
        this.logger.warn(
          `runFileContentPhase: content provider ${candidate.provider}/${candidate.model} failed: ${errorMessage}`,
        );
      }
    }
    if (contentResponse === null) {
      throw (
        lastContentError ??
        new BusinessException(
          'No file content provider could generate the requested file',
          'FILE_GENERATION_CONTENT_FAILED',
        )
      );
    }
    return { contentResponse, contentFallbackUsed };
  }

  private async dispatchFileGeneration(
    prompt: string,
    fileContent: string,
    format: string,
    contentResponse: LlmResponse,
    userId: string,
  ): Promise<string> {
    const config = AppConfig.get();
    const response = await httpRequest<FileGenerateResponse>({
      url: `${config.FILE_GENERATION_SERVICE_URL}/api/v1/internal/file-generations/generate`,
      method: 'POST',
      headers: { Authorization: buildInterServiceAuthHeader() },
      body: {
        prompt,
        content: fileContent,
        format,
        provider: contentResponse.provider,
        model: contentResponse.model,
        userId,
      },
      timeoutMs: 30_000,
    });
    if (!response.ok) {
      this.logger.error(
        `dispatchFileGeneration: file-gen service returned error status=${String(response.status)}`,
      );
      throw new BusinessException(
        `File generation service returned status ${String(response.status)}`,
        'FILE_GENERATION_SERVICE_REQUEST_FAILED',
      );
    }
    return response.data.generationId;
  }

  private buildFileGenerationExecutionOptions(threadSettings?: ThreadSettings): ExecutionOptions {
    const requestedMaxTokens = threadSettings?.maxTokens;
    const boundedRequestedMaxTokens =
      requestedMaxTokens !== null && requestedMaxTokens !== undefined
        ? Math.min(requestedMaxTokens, HARD_MAX_OUTPUT_TOKENS)
        : HARD_MAX_OUTPUT_TOKENS;

    return {
      fastPathEnabled: false,
      maxOutputTokens: Math.max(DEFAULT_MAX_OUTPUT_TOKENS, boundedRequestedMaxTokens),
      applyShortResponseConstraint: false,
    };
  }

  /**
   * Who writes the file: the admin's FILE_WRITER models first (Smart Router,
   * Assistant models), then any local file model. No hard-coded providers:
   * those failed the exposure gate whenever the admin had not exposed them.
   */
  private async buildFileContentProviderCandidates(
    fileWriters: FileContentCandidateOptions = {},
  ): Promise<FileContentCandidate[]> {
    const [admin, local] = await Promise.all([
      fileWriters.localOnly === true ? Promise.resolve([]) : this.fileWriterCandidates.resolve(),
      this.localModelSelection?.resolveModelList(3, LocalModelRole.LOCAL_FILE_GENERATION) ??
        Promise.resolve([]),
    ]);
    return toFileContentCandidates(admin, local, fileWriters);
  }

  private async resolveModel(model: string): Promise<string> {
    return model !== 'AUTO' ? model : (this.localModelSelection?.resolveDefaultModel() ?? 'AUTO');
  }

  private async buildImagePromptFromVision(
    userText: string,
    context: AssembledContext,
  ): Promise<string> {
    this.logger.log('Analyzing attached image with vision model before image generation');

    try {
      // Build a vision-specific context with a system prompt that extracts image details
      const visionContext: AssembledContext = {
        ...context,
        systemPrompt: `You are an expert image analyst specializing in creating precise image generation prompts. The user has attached a reference image and wants to generate a new image based on it.

Your task:
1. Study the attached image in EXTREME detail, covering ALL of the following aspects:
   - SUBJECTS: What is shown (people, animals, objects, scenes)? Describe poses, expressions, body language, clothing, accessories, hair, age, gender if applicable.
   - COMPOSITION: Layout, framing (close-up, wide shot, portrait, landscape), rule of thirds, symmetry, focal point, depth of field, camera angle (eye level, bird's eye, low angle).
   - COLORS: Dominant color palette, accent colors, color temperature (warm/cool), saturation level, color harmony (complementary, analogous, monochromatic).
   - LIGHTING: Direction (front, side, back, rim), quality (soft, hard, diffused, dramatic), time of day, shadows, highlights, ambient vs directional.
   - STYLE: Art style (photorealistic, digital art, oil painting, watercolor, anime, cartoon, 3D render, vector, pixel art, sketch, minimalist). Artistic influences or movements.
   - BACKGROUND: Setting, environment, scenery, depth, blur (bokeh), patterns, textures.
   - MOOD/ATMOSPHERE: Emotional tone, ambiance (serene, dramatic, whimsical, dark, vibrant, nostalgic, futuristic).
   - TEXTURES/MATERIALS: Surface qualities (glossy, matte, rough, smooth, metallic, fabric, organic).
   - TEXT/TYPOGRAPHY: Any text visible, font style, placement.

2. Consider the user's request: "${userText}"
   - If they want "similar", "like this", "recreate", describe the original faithfully and completely.
   - If they want modifications, incorporate those specific changes while keeping unmentioned aspects the same.

3. Output ONLY a single detailed image generation prompt (4-8 sentences). Format it as a direct description that an AI image generator will understand. Start with the main subject, then style, then details.

4. CRITICAL RULES:
   - Do NOT say "I see" or "The image shows" — write it as a generation instruction.
   - Do NOT add explanations, preambles, or commentary.
   - Start directly with the subject description (e.g., "A young woman with..." or "A serene mountain landscape...").
   - End with style and quality keywords (e.g., "photorealistic, highly detailed, 8K, professional photography" or "digital art, vibrant colors, trending on ArtStation").
   - Be SPECIFIC — say "warm golden sunset light" not just "nice lighting".
   - Include aspect ratio cues if the original has a distinctive shape.`,
      };

      // Through `callProvider`, NOT `callCloudProvider`. This hop used to dial
      // Gemini directly, which is a real paid vision call that skipped the
      // chokepoint entirely: attaching an image to an image-generation prompt
      // bought a frontier completion for free (audit U2). It bills to IMAGE
      // because that is the thing the user asked for - the vision read is a
      // step inside image generation, not a chat turn.
      const visionResponse = await this.callProvider(
        GEMINI_PROVIDER,
        VISION_PROMPT_MODEL,
        visionContext,
        Date.now(),
        false,
        undefined,
        undefined,
        undefined,
        TokenLedgerContext.IMAGE_GENERATION,
        { surface: PaygSurface.IMAGE, workflow: PAYG_WORKFLOW_VISION_PROMPT },
      );

      const generatedPrompt = visionResponse.content.trim();
      this.logger.log(`Vision analysis generated prompt: ${generatedPrompt.slice(0, 200)}...`);

      return generatedPrompt.length > 10 ? generatedPrompt : userText;
    } catch (error: unknown) {
      // A credit refusal is re-raised, never degraded. Falling back to the raw
      // prompt here would hand the user a visibly worse image and no reason for
      // it, while the 402 that explains it is thrown away.
      if (this.isPaygRefusal(error)) {
        throw error;
      }
      const msg = error instanceof Error ? error.message : 'Unknown error';
      this.logger.warn(`Vision analysis failed, using original prompt: ${msg}`);
      return userText;
    }
  }

  /** True for the 402 the chokepoint raises when credit runs out. */
  private isPaygRefusal(error: unknown): boolean {
    return error instanceof BusinessException && error.getStatus() === HttpStatus.PAYMENT_REQUIRED;
  }

  private async fetchConnectorConfig(provider: string): Promise<ConnectorConfigResponse> {
    const normalizedProvider = provider.toUpperCase();
    this.logger.debug(`fetchConnectorConfig: fetching config for provider=${normalizedProvider}`);
    const config = AppConfig.get();
    const encodedProvider = encodeURIComponent(normalizedProvider);
    const url = `${config.CONNECTOR_SERVICE_URL}/api/v1/internal/connectors/config?provider=${encodedProvider}`;

    const response = await httpRequest<ConnectorConfigResponse>({
      url,
      method: 'GET',
      headers: { Authorization: buildInterServiceAuthHeader() },
      timeoutMs: 10_000,
    });

    if (!response.ok) {
      throw toProviderHttpFailure({
        status: response.status,
        body: response.data,
        failureCode: 'CONNECTOR_CONFIG_FETCH_FAILED',
        fallbackMessage: `Failed to fetch connector config for provider ${provider}`,
      });
    }

    return response.data;
  }

  private normalizeCloudOllamaModel(model: string): string {
    return model.trim().replace(/:cloud$/i, '');
  }

  private resolveOllamaConnectorBaseUrl(connectorBaseUrl: string, fallbackBaseUrl: string): string {
    const trimmed = connectorBaseUrl.trim();
    if (!trimmed) {
      return fallbackBaseUrl;
    }

    const normalized = trimTrailingSlashes(trimmed);
    const isLocalhost = ['localhost', '127.0.0.1', '0.0.0.0'].some((pattern) =>
      normalized.includes(pattern),
    );
    if (isLocalhost) {
      return fallbackBaseUrl;
    }
    if (normalized.endsWith('/api')) {
      return normalized;
    }
    if (normalized.endsWith('/v1')) {
      return normalized.replace(/\/v1$/, '/api');
    }
    let hostname: string;
    try {
      const withScheme = normalized.startsWith('http') ? normalized : `https://${normalized}`;
      hostname = new URL(withScheme).hostname;
    } catch {
      hostname = '';
    }
    return hostname === 'ollama.com' || hostname.endsWith('.ollama.com')
      ? `${normalized}/api`
      : normalized;
  }
}
