import { ModelCapabilityClient } from '../clients/model-capability.client';
import { DEFAULT_TURN_EFFORT, OLLAMA_EFFORT_PROVIDERS } from '../constants/turn-effort.constants';
import {
  currentTurnEffort,
  defaultEffortWord,
  effortParameterName,
  effortValuesBelow,
  isFixedLowEffortCall,
  noteEffort,
  pickedEffortOf,
  withoutEffortOptions,
  withResolvedEffort,
} from '../utilities/turn-effort.utility';
import { chatSettingsRegistry } from '../../tunable-settings/settings/chat.settings';
import { readChatSetting } from '../../tunable-settings/utilities/chat-setting-reader.utility';
import { HttpStatus, Injectable, Logger, type OnModuleInit, Optional } from '@nestjs/common';
import { AsyncLocalStorage } from 'node:async_hooks';
import { CachedSettingsReader } from '@claw/shared-settings';
import {
  BillingErrorCode,
  type PaygFinalizeOutcome,
  PaygSurface,
  TokenLedgerContext,
} from '@claw/shared-types';
import type { PaygFinalizeUsage, PaygHold, PaygReleaseReason } from '@claw/shared-entitlements';
import { randomUUID } from 'node:crypto';
import { recordGet } from '../../../common/utilities';
import { withCallerAbort } from '../../../common/utilities/abort-signal.utility';
import {
  BusinessException,
  GenerationConcurrencyExceededException,
  RuntimeRunStoppedException,
} from '../../../common/errors';
import { GenerationConcurrencyService } from '../services/generation-concurrency.service';
import { ModelExposureClient } from '../clients/model-exposure.client';
import { ChatSurface } from '../../../common/enums/chat-surface.enum';
import { VENDOR_TOOL_SOURCES_STORE_MAX } from '../../vendor-tools/constants/vendor-tool.constants';
import { VendorToolBilling } from '../../vendor-tools/enums/vendor-tool.enums';
import { unmeteredVendorFee } from '../../vendor-tools/utilities/vendor-tool-fee.utility';
import type { VendorFeeOwner } from '../../vendor-tools/types/vendor-tool.types';
import { billedCodeRuns } from '../../vendor-tools/utilities/vendor-tool-price.utility';
import { vendorToolReportOf } from '../../vendor-tools/utilities/vendor-tool-report.utility';
import type { PaygHoldArgs, VendorFinalizeCalls } from '../types/vendor-tools-apply.types';
import type { VendorToolsTurn } from '../types/vendor-tools-turn.types';
import {
  heldVendorToolCost,
  heldVendorToolTokens,
  pickVendorToolsTurn,
} from '../utilities/vendor-tools-turn.utility';
import { VendorToolsManager } from './vendor-tools.manager';
import { ModelAuthorizationDenialReason } from '../enums/model-authorization-denial-reason.enum';
import { ModelAuthorizationMetricsService } from '../services/model-authorization-metrics.service';
import {
  ANTHROPIC_PROVIDER,
  FILE_GENERATION_PROVIDER,
  GEMINI_PROVIDER,
  IMAGE_PROVIDER_PREFIX,
  LLAMACPP_CONNECTOR_PROVIDER,
  LLAMACPP_PROVIDER,
  OLLAMA_CONNECTOR_PROVIDER,
  OLLAMA_PROVIDER,
  VIDEO_PROVIDER_PREFIX,
} from '../../../common/constants';
import type {
  LlmResponse,
  MessageRoutedData,
  OpenAiChatRequest,
  ThreadSettings,
} from '../types/execution.types';
import type { UnbilledThinkingSpend } from '../types/unbilled-thinking.types';
import type { AttemptRecord } from '../types/fallback-executor.types';
import type { JudgeRefereeConfig, JudgeRefereeResult } from '../types/judge-referee.types';
import type {
  ChokepointLedger,
  InternalGenerateArgs,
  InternalGenerateResponse,
  InternalGenerateSettleResponse,
  InternalGenerateStreamOptions,
} from '../types/internal-generate.types';
import type { InternalGenerateSettleDto } from '../dto/internal-generate-settle.dto';
import type { AssembledContext } from '../types/context.types';
import { ContextAssemblyManager } from './context-assembly.manager';
import { AttachmentDeliveryManager } from './attachment-delivery.manager';
import { deliveryEntriesOf, markCarried } from '../utilities/attachment-delivery.utility';
import type { FileDeliveryEntry } from '../types/file-delivery.types';
import { QualityCheckManager } from './quality-check.manager';
import { JudgeRefereeManager } from './judge-referee.manager';
import { SearchFirstManager } from './search-first.manager';
import { ChatStreamService } from '../services/chat-stream.service';
import { StreamCancellationService } from '../services/stream-cancellation.service';
import { isUserStopSignal } from '../utilities/user-stop.utility';
import { isOllamaTransport, openCallStop } from '../utilities/ollama-stop.utility';
import { audioUsageOf } from '../utilities/audio-usage.utility';
import type {
  HeldDispatchRequest,
  HeldDispatchResult,
  OllamaStop,
} from '../types/ollama-stop.types';
import { ProviderStreamExecutor } from './provider-stream-executor.manager';
import { ProgressActorType, ProviderToolDialect, StreamEventType } from '../../../common/enums';
import { PromptCachePolicyService } from '../services/prompt-cache-policy.service';
import { nativeAudioTokenEstimate } from '../utilities/native-audio.utility';
import { GeminiFilesApiManager } from './gemini-files-api.manager';
import type { StreamContext } from '../types/stream-execution.types';
import { LocalModelSelectionService } from '../services/local-model-selection.service';
import { AccessControlService } from '../services/access-control.service';
import { computeDefaultMaxTokensForProvider } from '../constants/output-token-bounds.constants';
import type { ExecutionOptions } from '../types/execution-options.types';
import {
  buildGetCrawledPageToolDefinition,
  numberCrawlPages,
} from '../utilities/crawl-retrieval-tool.utility';
import type { CrawlRetrievalContext } from '../types/crawl-retrieval.types';
import type { ToolLoopHoldLedger } from '../types/ollama-cloud-tool.types';
import { ModelOutputLimitClient } from '../clients/model-output-limit.client';
import { ModelUnavailableClient } from '../clients/model-unavailable.client';
import { ProviderCircuitBreakerManager } from './provider-circuit-breaker.manager';
import { MediaToolLoopManager } from './media-tool-loop.manager';
import { ChatContextGatewayManager } from './chat-context-gateway.manager';
import { PluginToolLoopManager } from './plugin-tool-loop.manager';
import { isAbortedSignal } from '../utilities/media-metadata.utility';
import { releaseReasonFor, withCallDeadline } from '../utilities/call-deadline.utility';
import {
  isRedeemedJobFunding,
  redeemJobFunding,
} from '../utilities/deep-research-job-funding.utility';
import { wantsMediaTools } from '../utilities/media-tool-eligibility.utility';
import { hasPluginRefs, needsPluginLoop } from '../utilities/plugin-refs.utility';
import { paygForPluginRound } from '../utilities/plugin-payg-round.utility';
import { SamplingParameterSupportManager } from './sampling-parameter-support.manager';
import {
  isPaygDelegatedProvider,
  isPaygExemptProvider,
  isRuntimeAgentCall,
  normalizePaygProvider,
  paygSurfaceForTokenContext,
  paygUnmeteredHold,
  paygWorkflowForTokenContext,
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
  PAYG_WORKFLOW_VISION_HELPER,
  PAYG_WORKFLOW_VISION_PROMPT,
} from '../constants/payg.constants';
import type { HelperExecution, VisionHelperInvoker } from '../types/vision-helper.types';
import { VisionHelperManager } from './vision-helper.manager';
import { VideoDeliveryManager } from './video-delivery.manager';
import { VISION_PROMPT_MODEL } from '../constants/vision-prompt.constants';
import { FileWriterCandidatesClient } from '../clients/file-writer-candidates.client';
import type { ChokepointCall, ChokepointUsage, PaygCallOptions } from '../types/payg.types';
import { LabModelRole } from '../../../common/enums/lab-model-role.enum';
import { LAB_HELPER_SURFACES } from '../constants/lab-run.constants';
import type { LabCallAdmission } from '../types/lab-run.types';
import { isLabCall } from '../utilities/lab-run.utility';
import { assertTurnMayStartGeneration } from '../utilities/turn-charge.utility';
import { IMAGE_GENERATION_PLAN_FEATURE } from '../constants/plan-feature-refusal.constants';
import { imagePlanRefusalResponse } from '../utilities/plan-feature-refusal.utility';
import { isGenerationProvider } from '../utilities/generation-provider.utility';
import {
  assertLocalOnlyAllows,
  currentLocalOnlyTurn,
  isLocalOnlyMode,
} from '../utilities/local-only-turn.utility';
import { countOrHold } from '../utilities/director-charges.utility';
import { buildDirectorModel, toolDirectorModel } from '../utilities/video-director-model.utility';
import { VideoGenerationManager } from './video-generation.manager';
import { InternalGenerateSettlementManager } from './internal-generate-settlement.manager';
import { InternalGenerateTransportManager } from './internal-generate-transport.manager';
import { InternalGenerateManager } from './internal-generate.manager';
import { NativeToolCatalogManager } from './native-tool-catalog.manager';
import { ProviderReplyManager } from './provider-reply.manager';
import type { AttachmentMemoryPart } from '../types/attachment-memory.types';
import { laneAttachmentMemory } from '../utilities/attachment-memory.utility';
import { buildChainFailureError } from '../utilities/chain-failure.utility';
import {
  normalizeCloudOllamaModel,
  resolveOllamaConnectorBaseUrl,
} from '../utilities/ollama-connector-url.utility';
import {
  hasNativeToolCatalog,
  usesAnthropicNativeTransport,
} from '../utilities/provider-request-shape.utility';
import { isGenerationResponse } from '../utilities/candidate-attempt.utility';
import { cancelledCall, estimatePromptTokens } from '../utilities/prompt-estimate.utility';
import { estimateTokensFromText } from '../utilities/token-estimator.utility';
import { isPaygRefusal } from '../utilities/payg-refusal.utility';
import { chargeIdOf } from '../utilities/file-try-charge.utility';
import { ProviderRequestBodyManager } from './provider-request-body.manager';
import { ProviderConnectorConfigManager } from './provider-connector-config.manager';
import { ProviderTransportManager } from './provider-transport.manager';
import { FileGenerationDispatchManager } from './file-generation-dispatch.manager';
import { ImageGenerationDispatchManager } from './image-generation-dispatch.manager';
import { OllamaToolLoopManager } from './ollama-tool-loop.manager';
import { ProviderStreamTransportManager } from './provider-stream-transport.manager';
import type {
  ChatExecutionLaneInjections,
  StreamCloudRequest,
} from '../types/chat-execution-collaborators.types';
import { ChatExecutionLanesManager } from './chat-execution-lanes.manager';
import { ProviderRecoveryManager } from './provider-recovery.manager';
import { ExecutionPreparationManager } from './execution-preparation.manager';
import { CandidateChainManager } from './candidate-chain.manager';

@Injectable()
export class ChatExecutionManager implements OnModuleInit {
  // Admin-managed FILE_WRITER models (F0). A plain instance, like the other
  // per-request clients, so the manager's constructor stays unchanged.
  private readonly fileWriterCandidates = new FileWriterCandidatesClient();

  // Learned "model X rejects sampling parameter Y" (process-wide, TTL'd).
  private readonly samplingSupport = new SamplingParameterSupportManager();

  // Compare-lane holds that were sized for the cache-write premium (ADR-153).
  // Identity-keyed: the hold object travels unchanged to the lane's own call.
  private readonly holdsCoveringCachePremium = new WeakSet<PaygHold>();

  // The vendor tools a compare lane's hold was sized for; the lane's own call carries exactly these.
  private readonly compareLaneVendorTools = new WeakMap<PaygHold, VendorToolsTurn>();
  // How a hold's code runs are counted at settlement (per run, per container session, or free next to a search).
  private readonly codeBillingByHold = new WeakMap<PaygHold, VendorToolBilling>();
  private readonly vendorFeeByHold = new WeakMap<PaygHold, VendorFeeOwner>();

  // Caller-taken holds already handed to a paid pass or given back (see `withCallerHold`).
  private readonly takenCallerHolds = new WeakSet<PaygHold>();

  // Calls a Deep research job pays for: its ledger holds and books them, so nothing of the user's is touched.
  private readonly jobFundedHolds = new WeakSet<PaygHold>();

  // Hidden thinking a failed stream had already reported, keyed by the error it ended with (ADR-267).
  private readonly thinkingOfFailedStreams = new WeakMap<Error, UnbilledThinkingSpend>();

  private readonly logger = new Logger(ChatExecutionManager.name);

  private readonly modelExposure = new ModelExposureClient();
  private readonly modelCapability = new ModelCapabilityClient();

  private readonly authorizationMetrics = new ModelAuthorizationMetricsService();

  // Marks the async chain of an already-slotted generation call, so a nested re-entry into this
  // chokepoint (a plugin tool-loop round, a media tool-loop round, the vision helper's own call) never
  // takes a second concurrency slot for what is still one user-initiated generation. A genuinely
  // sibling call — each Compare lane's own `callProvider` — runs on its own async chain and still gets
  // its own slot (docs/11-runbooks/dos-resilience-controls.md §3).
  private readonly generationConcurrencyContext = new AsyncLocalStorage<boolean>();

  // Collaborators built here, not injected: they carry no wiring of their own and
  // share this chokepoint's connector lookup and billing steps.
  private readonly toolCatalogs = new NativeToolCatalogManager();

  private readonly providerReplies = new ProviderReplyManager(this.toolCatalogs);

  private readonly internalSettlement: InternalGenerateSettlementManager;

  private readonly internalGenerate: InternalGenerateManager;
  private readonly candidateChain: CandidateChainManager;

  private readonly recovery: ProviderRecoveryManager;

  private readonly vendorTools: VendorToolsManager;

  private readonly requestBodies: ProviderRequestBodyManager;

  private readonly connectorConfig: ProviderConnectorConfigManager;

  private readonly transport: ProviderTransportManager;

  private readonly streamTransport: ProviderStreamTransportManager;

  private readonly toolLoop: OllamaToolLoopManager;

  private readonly imageDispatch: ImageGenerationDispatchManager;

  private readonly fileDispatch: FileGenerationDispatchManager;

  constructor(
    private readonly contextAssembly: ContextAssemblyManager,
    private readonly qualityCheckManager: QualityCheckManager,
    private readonly judgeRefereeManager: JudgeRefereeManager,
    private readonly chatStreamService: ChatStreamService,
    private readonly searchFirstManager: SearchFirstManager,
    private readonly accessControlService: AccessControlService,
    geminiFilesApiManager: GeminiFilesApiManager,
    localModelSelection?: LocalModelSelectionService,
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
    @Optional() modelOutputLimits?: ModelOutputLimitClient,
    // Optional for the same reason. Without it the account-exhaustion breaker
    // is per replica, in memory (the pre-addendum behaviour).
    @Optional() sharedProviderBreaker?: ProviderCircuitBreakerManager,
    // Optional for the same reason. Without it a VIDEO_* provider falls through to
    // the chat path (ADR-137).
    @Optional() private readonly videoGeneration?: VideoGenerationManager,
    // Optional for the same reason. Without it a retired model is still
    // substituted, just never reported to connector-service (ADR-151).
    @Optional() modelUnavailable?: ModelUnavailableClient,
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
    // Optional for the same reason. Without it the registry defaults apply (rule 76); Nest always supplies it.
    @Optional() private readonly settings?: CachedSettingsReader,
  ) {
    const lanes = this.buildLanes({
      geminiFilesApiManager,
      localModelSelection,
      modelOutputLimits,
      sharedProviderBreaker,
      modelUnavailable,
      settings,
    });
    this.requestBodies = lanes.requestBodies;
    this.connectorConfig = lanes.connectorConfig;
    this.transport = lanes.transport;
    this.streamTransport = lanes.streamTransport;
    this.toolLoop = lanes.toolLoop;
    this.imageDispatch = lanes.imageDispatch;
    this.fileDispatch = lanes.fileDispatch;
    this.recovery = lanes.recovery;
    this.vendorTools = new VendorToolsManager(accessControlService, settings);
    this.candidateChain = this.buildCandidateChainManager();
    this.internalSettlement = new InternalGenerateSettlementManager(
      accessControlService,
      this.chokepointLedger(),
    );
    this.internalGenerate = new InternalGenerateManager(
      accessControlService,
      (provider) => this.connectorConfig.resolveProviderConfig(provider),
      new InternalGenerateTransportManager(
        accessControlService,
        this.providerReplies,
        this.internalSettlement,
      ),
      this.internalSettlement,
      {
        resolve: (provider, model) => this.internalDefaultEffort(provider, model),
        refused: (provider, model, value) =>
          this.samplingSupport.record(`${provider}/${model}`, effortParameterName(value)),
      },
    );
  }

  /** The lowest level an internal helper call sends, as a chat call with no pick would (ADR-358). */
  private async internalDefaultEffort(
    provider: string,
    model: string,
  ): Promise<string | undefined> {
    if (!readChatSetting(this.settings, chatSettingsRegistry.settings.lowestEffortByDefault)) {
      return undefined;
    }
    const listed = await this.modelCapability.resolveEffortValues(provider, model);
    return defaultEffortWord(
      provider,
      this.recovery.withoutRefusedEfforts({ provider, model }, listed),
    );
  }

  /** The collaborators of a provider call, wired back to this chokepoint's own steps. */
  private buildLanes(injected: ChatExecutionLaneInjections): ChatExecutionLanesManager {
    return new ChatExecutionLanesManager({
      ...injected,
      logger: this.logger,
      contextAssembly: this.contextAssembly,
      toolCatalogs: this.toolCatalogs,
      providerReplies: this.providerReplies,
      samplingSupport: this.samplingSupport,
      accessControlService: this.accessControlService,
      chatStreamService: this.chatStreamService,
      fileWriterCandidates: this.fileWriterCandidates,
      thinkingOfFailedStreams: this.thinkingOfFailedStreams,
      providerStreamExecutor: this.providerStreamExecutor,
      streamCancellation: this.streamCancellation,
      callProvider: (...args) => this.callProvider(...args),
      resolveOllamaBaseUrl: (stored, fallback) =>
        this.resolveOllamaConnectorBaseUrl(stored, fallback),
      markProviderDispatch: (context, signal) => this.markProviderDispatch(context, signal),
      buildImagePromptFromVision: (userText, context) =>
        this.buildImagePromptFromVision(userText, context),
      withSearchedVideos: (...args) => this.withSearchedVideos(...args),
      withAttachmentDelivery: (...args) => this.withAttachmentDelivery(...args),
      paygRequestedMaxOutputTokens: (...args) => this.paygRequestedMaxOutputTokens(...args),
    });
  }

  /** The turn's candidate chain, wired back to this chokepoint's calls. */
  private buildCandidateChainManager(): CandidateChainManager {
    return new CandidateChainManager({
      logger: this.logger,
      chatStreamService: this.chatStreamService,
      accessControlService: this.accessControlService,
      qualityCheckManager: this.qualityCheckManager,
      judgeRefereeManager: this.judgeRefereeManager,
      searchFirstManager: this.searchFirstManager,
      attachmentDelivery: this.attachmentDelivery,
      callProvider: (...args) => this.callProvider(...args),
      invokeProviderWithProgress: (...args) => this.invokeProviderWithProgress(...args),
      runJudgeRefereePipeline: (...args) => this.runJudgeRefereePipeline(...args),
      withSearchedVideos: (...args) => this.withSearchedVideos(...args),
      mediaWithoutTools: (...args) => this.makeMediaWithoutTools(...args),
    });
  }

  private async makeMediaWithoutTools(
    candidate: { provider: string; model: string },
    context: AssembledContext,
    startTime: number,
    routingMode: string | undefined,
  ): Promise<LlmResponse | undefined> {
    const directorModel = toolDirectorModel({
      context,
      ...candidate,
      routingMode,
      usedFallback: true,
      callProvider: (...args) => this.callProvider(...args),
    });
    return this.mediaToolLoop?.answerWithoutTools({
      context,
      ...candidate,
      startTime,
      ...(directorModel === undefined ? {} : { directorModel }),
    });
  }

  private chokepointLedger(): ChokepointLedger {
    return {
      recordUnbilledThinking: (userId, response, context) =>
        this.recordUnbilledThinking(userId, response, context),
      finalizePaygHold: (hold, response) => this.finalizePaygHold(hold, response),
      paygUsageOf: (response) => this.paygUsageOf(response),
      disclosableCostOf: (hold, outcome) => this.disclosableCostOf(hold, outcome),
      recordChokepointUsage: (userId, response, settledReservationIds) =>
        this.recordChokepointUsage(userId, response, settledReservationIds),
    };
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

  /** Answers one routed message: the candidate chain, until a model replies. */
  async execute(
    payload: MessageRoutedData,
    context: AssembledContext,
    threadSettings?: ThreadSettings,
    crawlRetrieval?: CrawlRetrievalContext,
  ): Promise<LlmResponse> {
    return this.candidateChain.execute(payload, context, threadSettings, crawlRetrieval);
  }

  /** The reply ceiling the remaining allowance pays for. Not private: specs reach it here. */
  applyQuotaCeiling(
    ...args: Parameters<ExecutionPreparationManager['applyQuotaCeiling']>
  ): Promise<ExecutionOptions> {
    return this.candidateChain.preparation.applyQuotaCeiling(...args);
  }

  /** The SEARCH_FIRST enrichment of a turn. Not private: specs reach it here. */
  maybeRunSearchFirst(
    ...args: Parameters<ExecutionPreparationManager['maybeRunSearchFirst']>
  ): ReturnType<ExecutionPreparationManager['maybeRunSearchFirst']> {
    return this.candidateChain.preparation.maybeRunSearchFirst(...args);
  }

  /** The error a caller sees when every candidate failed. Not private: specs reach it here. */
  buildChainFailureError(lastError: unknown, attempts: AttemptRecord[]): unknown {
    return buildChainFailureError(lastError, attempts);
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
      !needsPluginLoop(executionContext) &&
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
    const { baseUrl, apiKey, gatewayHeaders } = await this.connectorConfig.resolveProviderConfig(
      candidate.provider,
    );
    const initialBody = this.requestBodies.ollama.buildOllamaChatRequestBody(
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
    const response = await this.toolLoop.runOllamaCloudToolLoop({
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
    const directorModel = toolDirectorModel({
      context: call.laneInput,
      provider,
      model,
      routingMode,
      usedFallback,
      callProvider: (...args) => this.callProvider(...args),
    });
    return loop.run({
      ...(directorModel === undefined ? {} : { directorModel }),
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
    const offersMedia = this.offersMediaTools(context, provider, model, undefined);
    if (!this.canStreamCandidate(provider) || needsPluginLoop(context) || offersMedia) {
      const answer = (laneContext: AssembledContext): Promise<LlmResponse> =>
        this.callProvider(
          provider,
          model,
          laneContext,
          startTime,
          false,
          threadSettings,
          undefined,
          undefined,
          TokenLedgerContext.COMPARE,
          paygCall,
        );
      // The buffered path (plugins, media tools, a provider that cannot stream) must stop with the lane too. The
      // media loop holds the thread's Stop key itself; a plugin lane holds it for its whole answer, so a Stop that
      // arrives while one tool runs ends the rest of the round (the loop reads this turn signal, not the registry).
      const deadlined = withCallDeadline(context, streamContext.abortSignal);
      return offersMedia
        ? answer(deadlined)
        : this.underTurnStop(provider, deadlined, streamContext.threadId, answer);
    }
    return this.streamCandidate(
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

  /** The URL, body and protocol of a cloud stream. Not private: specs reach it here. */
  resolveStreamCloudRequest(
    ...args: Parameters<ProviderStreamTransportManager['resolveStreamCloudRequest']>
  ): Promise<StreamCloudRequest> {
    return this.streamTransport.resolveStreamCloudRequest(...args);
  }

  /** One real provider stream under the web Stop. Not private: specs reach it here. */
  runExecutor(
    ...args: Parameters<ProviderStreamTransportManager['runExecutor']>
  ): Promise<LlmResponse> {
    return this.streamTransport.runExecutor(...args);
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
    return this.recovery.withProviderRecovery(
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
    const limitedOptions = await this.applyVendorTools(
      candidate.provider,
      candidate.model,
      context,
      await this.applyPromptCaching(
        candidate.provider,
        candidate.model,
        await this.recovery.applyProviderLimits(
          candidate.provider,
          candidate.model,
          context,
          requestedOptions,
        ),
        paygCall,
      ),
      paygCall,
      tokenContext,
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
    const executionOptions = await this.withTurnEffortOptions(
      candidate,
      this.withLabCeiling(lab, candidate.provider, context, limitedOptions),
      isFixedLowEffortCall(ledgerContext, paygCall?.workflow),
    );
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
      dispatched = await this.streamTransport.dispatchStreamCandidate(
        candidate,
        context,
        startTime,
        usedFallback,
        threadSettings,
        this.applyPaygCeiling(hold, requestedMax, executionOptions, threadSettings),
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
    // The Stop beat the request to the network: the provider had nothing, so nothing is billed or counted.
    if (await this.releaseNeverSent(hold, dispatched)) {
      return { ...dispatched, tokenContext: dispatched.tokenContext ?? ledgerContext };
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

    // One Stop for the whole review: a Stop during the critic must not leave the judge or a revision to run.
    return this.underTurnStop(response.provider, context, payload.threadId, (reviewContext) =>
      this.judgeRefereeManager.evaluate(response, reviewContext, config, payload, threadSettings),
    );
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
        // Used up here, so the same grant can never carry a second call (the one credit retry keeps it).
        redeemJobFunding(paygCall?.jobFunding, provider, model);
        return this.routeProviderCall(
          provider,
          model,
          laneInput,
          startTime,
          usedFallback,
          threadSettings,
          routingMode,
          // The grant covers a plain text call: no vendor search, whose fee it does not hold.
          paygCall?.jobFunding === undefined
            ? executionOptions
            : {
                fastPathEnabled: false,
                applyShortResponseConstraint: false,
                ...executionOptions,
                vendorToolsOff: true,
              },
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
    const jobFunded = paygCall?.jobFunding !== undefined;
    if (!jobFunded && this.pluginToolLoop !== undefined && needsPluginLoop(laneInput)) {
      const loop = this.pluginToolLoop;
      const run = (context: AssembledContext): Promise<LlmResponse> =>
        loop.run({
          context,
          executionOptions,
          provider,
          model,
          threadId: paygCall?.threadId ?? context.pluginTurn?.threadId,
          messageId: context.pluginTurn?.messageId,
          runId: context.pluginTurn?.runId,
          zeroRetention: context.pluginTurn?.zeroRetention,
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
      return this.underLabStop(provider, laneInput, paygCall?.threadId, run);
    }
    // Media tools (rule 59): a tool-calling chat model may decide to make an image, video or audio.
    // The same chokepoint as plugins, so every surface listed in MEDIA_TOOL_SURFACES behaves alike.
    // Each round re-enters here with `mediaToolsHandled`, as its own metered call.
    if (
      !jobFunded &&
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
    return this.recovery.withProviderRecovery(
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

  /** One reserve → dispatch → settle pass of the buffered chokepoint. */
  private async callProviderOnce(
    call: ChokepointCall,
    requestedOptions: ExecutionOptions | undefined,
    tokenContext: TokenLedgerContext | undefined,
    paygCall: PaygCallOptions | undefined,
  ): Promise<LlmResponse> {
    const { provider, model, context } = call;
    const limitedOptions = await this.applyVendorTools(
      provider,
      model,
      context,
      await this.applyPromptCaching(
        provider,
        model,
        await this.recovery.applyProviderLimits(provider, model, context, requestedOptions),
        paygCall,
      ),
      paygCall,
      tokenContext,
    );
    const ledgerContext = tokenContext ?? TokenLedgerContext.CHAT;
    const lab = await this.admitIfLabCall(provider, model, context, ledgerContext, paygCall, {
      requested: limitedOptions,
    });
    const executionOptions = await this.withTurnEffortOptions(
      { provider, model },
      this.withLabCeiling(lab, provider, context, limitedOptions),
      isFixedLowEffortCall(ledgerContext, paygCall?.workflow),
    );
    try {
      return await this.reserveDispatchSettle(call, executionOptions, ledgerContext, paygCall, lab);
    } finally {
      // A call that never produced usage frees its quota and run hold (no-op once settled).
      lab?.settle(0);
    }
  }

  /**
   * The effort of one call, as far as this model and this request shape can carry it: the user's pick, else the
   * lowest level the model takes (`chat.lowestEffortByDefault`), because a provider's own default may think at
   * length and the user pays for it (ADR-358). Graders and input readers, and every call while `chat.effortEnabled`
   * is off, ignore the pick. Anthropic outside the Messages API has no effort field, so it counts as a model with no
   * level.
   */
  private async withTurnEffortOptions(
    target: { provider: string; model: string },
    options: ExecutionOptions | undefined,
    isFixedLow: boolean,
  ): Promise<ExecutionOptions | undefined> {
    const settings = chatSettingsRegistry.settings;
    const picked =
      isFixedLow || !readChatSetting(this.settings, settings.effortEnabled)
        ? undefined
        : (pickedEffortOf(options?.effortProfile) ?? currentTurnEffort());
    if (picked === undefined && !readChatSetting(this.settings, settings.lowestEffortByDefault)) {
      return withoutEffortOptions(options);
    }
    if (options?.effortOff === true) {
      if (picked !== undefined) noteEffort(target, picked, null);
      return withoutEffortOptions(options);
    }
    // An Ollama lane does not think unless a level is sent, so its default needs no lookup.
    const needsLevels = picked !== undefined || !OLLAMA_EFFORT_PROVIDERS.includes(target.provider);
    const known =
      needsLevels && this.carriesEffort(target.provider, options)
        ? await this.modelCapability.resolveEffortValues(target.provider, target.model)
        : [];
    const listed = effortValuesBelow(known, options?.effortBelow);
    return picked === undefined
      ? withResolvedEffort(
          target,
          DEFAULT_TURN_EFFORT,
          this.recovery.withoutRefusedEfforts(target, listed),
          options,
          true,
        )
      : withResolvedEffort(target, picked, listed, options, false);
  }

  /** Whether the request shape of this call has an effort field at all. */
  private carriesEffort(provider: string, options: ExecutionOptions | undefined): boolean {
    return provider !== ANTHROPIC_PROVIDER || usesAnthropicNativeTransport(provider, options);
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
        return { ...cancelledCall(this.contextAssembly, call, false), tokenContext: ledgerContext };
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
    // The Stop beat the request to the network: the provider had nothing, so nothing is billed or counted.
    if (await this.releaseNeverSent(hold, response)) {
      return { ...response, tokenContext: ledgerContext };
    }
    // Feature 2 - tag the produced usage with the call context (CHAT default).
    // Image / file generation responses carry no token usage so we leave them
    // untagged to keep them out of the token ledger.
    if (isGenerationResponse(response)) {
      return response;
    }
    const tagged: LlmResponse = {
      ...response,
      tokenContext: ledgerContext,
      ...(hold.clamped ? { paygClamped: true } : {}),
      ...this.fileDeliveryPart(context, provider, model),
    };
    const chargeId = chargeIdOf(paygCall);
    const { settledCost, recorded } = await this.settlePaygHold(
      hold,
      tagged,
      context.userId,
      paygCall?.threadId,
      chargeId,
    );
    this.settleLabCall(lab, tagged, recorded);
    // The next turn of an agent run may be served by another replica, which has
    // no in-flight claim of this call: its gate must find the tokens counted.
    // A file try is refunded by its saved charges (ADR-319), so each is saved before the try can end.
    if (isRuntimeAgentCall(paygCall) || chargeId !== undefined) {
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
   * A lab step (Consensus, Escalation, a pipeline stage...) asks for the plugin loop with no Stop of its own: its run
   * holds the thread's Stop key, and the loop must listen to it, or a card keeps waiting and a late yes runs the
   * change after Stop (L1). Normal chat and Compare lanes arrive with their turn signal already set and keep it.
   */
  private underLabStop(
    provider: string,
    context: AssembledContext,
    threadId: string | undefined,
    work: (context: AssembledContext) => Promise<LlmResponse>,
  ): Promise<LlmResponse> {
    const key = threadId ?? context.pluginTurn?.threadId ?? '';
    return context.userStopSignal === undefined && key !== ''
      ? this.underTurnStop(provider, context, key, work)
      : work(context);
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
        this.applyPaygCeiling(hold, requestedMax, executionOptions, threadSettings),
      );
      return { hold, response };
    } catch (error: unknown) {
      return webStop?.stopped() === true && !isAbortedSignal(context.callAbortSignal)
        ? { hold, response: cancelledCall(this.contextAssembly, call, reachedProvider) }
        : this.abandonDispatch(pass, hold, reachedProvider, error);
    }
  }

  /** Gives the hold of a call the Stop ended before its request left back as CANCELLED; true when it did. */
  private async releaseNeverSent(hold: PaygHold, response: LlmResponse): Promise<boolean> {
    if (response.requestNeverSent !== true) {
      return false;
    }
    await this.accessControlService.releaseCredit(hold, 'CANCELLED');
    return true;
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
   * (the prompt estimate, never zero). The output charged is the estimate of the words the live preview had already
   * shown the owner (ADR-337): none on a buffered call. Settles the hold once, counts the tokens on the quota, then
   * ends the call.
   */
  private async settleStoppedAgentCall(
    call: ChokepointCall,
    hold: PaygHold,
    ledgerContext: TokenLedgerContext,
    paygCall: PaygCallOptions | undefined,
    lab: LabCallAdmission | undefined,
  ): Promise<never> {
    const { provider, model, context, startTime, usedFallback } = call;
    const shown = (await context.answerPreview?.shown()) ?? '';
    const billed: LlmResponse = {
      content: '',
      provider,
      model,
      inputTokens: estimatePromptTokens(this.contextAssembly, context),
      outputTokens: shown === '' ? 0 : estimateTokensFromText(shown),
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
          promptTokens: estimatePromptTokens(this.contextAssembly, context),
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
        promptTokens: estimatePromptTokens(this.contextAssembly, context),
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
      nativeMediaTransport: !hasNativeToolCatalog(executionOptions),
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
  } & AttachmentMemoryPart {
    const plan = context.attachmentDelivery;
    if (plan?.provider !== provider || plan.model !== model || plan.decisions.length === 0) {
      return {};
    }
    const helperExecutions = plan.helperExecutions ?? [];
    const memory = laneAttachmentMemory(plan, context.earlierFileIds);
    // The turn's shared log: a multi-call mode stores it on its final answer.
    context.attachmentMemory?.push(memory);
    return {
      fileDelivery: markCarried(deliveryEntriesOf(plan.decisions), context.earlierFileIds),
      ...(helperExecutions.length > 0 ? { helperExecutions } : {}),
      ...memory,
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
    const laneOptions = await this.vendorTools.apply({
      provider: args.provider,
      model: args.model,
      surface: ChatSurface.COMPARE,
      context: planned,
      options: executionOptions,
      paygSurface: PaygSurface.COMPARE,
    });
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
      ...(laneOptions === undefined ? {} : { executionOptions: laneOptions }),
    });
    if (executionOptions?.anthropicPromptCache === true) {
      this.holdsCoveringCachePremium.add(hold);
    }
    const laneTools = pickVendorToolsTurn(laneOptions);
    if (laneTools !== undefined) {
      this.compareLaneVendorTools.set(hold, laneTools);
    }
    return hold;
  }

  /**
   * Adds the provider's own tools to a call that writes an answer, or leaves it as it was. A normal chat answer asks
   * for them (`vendorToolsOffer`); a compare lane carries what its hold was sized for. Anything else (labs, judge,
   * critic, helpers, deep research, the coding agent, a retry that dropped them) gets none. Runs after caching is
   * decided and before the hold, so the reservation covers what the tools may cost.
   */
  private async applyVendorTools(
    provider: string,
    model: string,
    context: AssembledContext,
    options: ExecutionOptions | undefined,
    paygCall: PaygCallOptions | undefined,
    tokenContext: TokenLedgerContext | undefined,
  ): Promise<ExecutionOptions | undefined> {
    if (options?.vendorToolsOff === true) {
      return options;
    }
    const laneTools =
      paygCall?.hold === undefined ? undefined : this.compareLaneVendorTools.get(paygCall.hold);
    if (laneTools !== undefined) {
      return {
        fastPathEnabled: false,
        applyShortResponseConstraint: false,
        ...options,
        ...laneTools,
      };
    }
    // Only the call that writes the user's answer: a judge, critic, lab or the coding agent shares these options
    // but is billed under its own surface.
    const paygSurface =
      paygCall?.surface ?? paygSurfaceForTokenContext(tokenContext ?? TokenLedgerContext.CHAT);
    if (options?.vendorToolsOffer !== true || paygSurface !== PaygSurface.CHAT) {
      return options;
    }
    return this.vendorTools.apply({
      provider,
      model,
      surface: context.platformSurface ?? ChatSurface.CHAT,
      context,
      options,
      paygSurface,
    });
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
  /** The hold for one provider call; remembers how its vendor code runs are to be counted at settlement. */
  private async reservePaygHold(args: PaygHoldArgs): Promise<PaygHold> {
    const hold = await this.placePaygHold(args);
    const billing = args.executionOptions?.vendorToolsPlan?.codeBilling;
    if (billing !== undefined) {
      this.codeBillingByHold.set(hold, billing);
    }
    const plan = args.executionOptions?.vendorToolsPlan;
    if (plan !== undefined) {
      this.vendorFeeByHold.set(hold, {
        userId: args.context.userId,
        provider: normalizePaygProvider(args.provider),
        model: args.model,
        surface: args.paygCall?.surface ?? paygSurfaceForTokenContext(args.ledgerContext),
        plan,
      });
    }
    return hold;
  }

  private async placePaygHold(args: {
    provider: string;
    model: string;
    context: AssembledContext;
    ledgerContext: TokenLedgerContext;
    requestedMax: number;
    paygCall: PaygCallOptions | undefined;
    executionOptions?: ExecutionOptions;
  }): Promise<PaygHold> {
    const supplied =
      this.takeCallerHold(args.paygCall?.hold) ??
      this.jobFundedHold(args.paygCall, args.requestedMax);
    if (supplied !== undefined) {
      return supplied;
    }
    // image-service and file-generation-service meter their own provider calls.
    // Reserving here as well would debit one generation twice, and the response
    // carries no usage to reconcile the second hold against.
    if (isPaygDelegatedProvider(args.provider)) {
      return this.delegatedHold(args.provider, args.requestedMax);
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
    const textAndCatalogTokens = this.textAndCatalogTokens(
      args.provider,
      args.context,
      args.executionOptions,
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
          // The vendor tools' results are prompt; their fees are held as money, never as tokens.
          ...heldVendorToolCost(args.executionOptions),
          promptTokens: textAndCatalogTokens + heldVendorToolTokens(args.executionOptions),
          cachedPromptTokens: 0,
          ...this.optionalHoldFields(args.context, args.executionOptions, textAndCatalogTokens),
          requestedMaxOutputTokens: args.requestedMax,
        });
  }

  /** Hold fields only some calls have. */
  private optionalHoldFields(
    context: AssembledContext,
    options: ExecutionOptions | undefined,
    textAndCatalogTokens: number,
  ): { audioPromptTokens?: number; cacheWritePromptTokens?: number } {
    const audioPromptTokens = nativeAudioTokenEstimate(context);
    return {
      // Native audio is held at the model's audio rate when it has one.
      ...(audioPromptTokens > 0 ? { audioPromptTokens } : {}),
      // F093: a call that asks Anthropic to cache could be billed the whole prompt as a cache WRITE.
      // Settlement is capped at the hold, so the hold must already cover that premium.
      ...(options?.anthropicPromptCache === true
        ? { cacheWritePromptTokens: textAndCatalogTokens }
        : {}),
    };
  }

  /**
   * The prompt size the credit hold sends, which is what a plan's per-call input
   * limit is compared with: the prompt, a cached tool catalog, the vendor tools.
   */
  heldPromptTokens(
    provider: string,
    context: AssembledContext,
    options: ExecutionOptions | undefined,
  ): number {
    return this.textAndCatalogTokens(provider, context, options) + heldVendorToolTokens(options);
  }

  private textAndCatalogTokens(
    provider: string,
    context: AssembledContext,
    options: ExecutionOptions | undefined,
  ): number {
    return (
      estimatePromptTokens(this.contextAssembly, context) +
      this.requestBodies.anthropic.cachedToolCatalogTokens(provider, options, context)
    );
  }

  /** The job's ledger already holds this call's cost; the provider may answer only as long as it granted. */
  private jobFundedHold(
    paygCall: PaygCallOptions | undefined,
    requestedMax: number,
  ): PaygHold | undefined {
    const funding = paygCall?.jobFunding;
    if (funding === undefined) {
      return undefined;
    }
    if (!isRedeemedJobFunding(funding)) {
      throw new Error('job funding was not accepted for this call');
    }
    const hold = paygUnmeteredHold(Math.min(requestedMax, funding.maxOutputTokens));
    this.jobFundedHolds.add(hold);
    return hold;
  }

  /** That service bills on its own, so a turn run again must not ask it twice (ADR-286). */
  private async delegatedHold(provider: string, requestedMax: number): Promise<PaygHold> {
    // A file is not asked twice either: its own hold answers a repeated turn with the same file.
    if (provider !== FILE_GENERATION_PROVIDER) {
      await assertTurnMayStartGeneration();
    }
    return paygUnmeteredHold(requestedMax);
  }

  /** The OpenAI-compatible body of a call. Not private: specs reach it here. */
  buildChatRequestBody(
    ...args: Parameters<ProviderRequestBodyManager['buildChatRequestBody']>
  ): OpenAiChatRequest {
    return this.requestBodies.buildChatRequestBody(...args);
  }

  /** The streamed twin of `buildChatRequestBody`. Not private: specs reach it here. */
  buildStreamingChatBody(
    ...args: Parameters<ProviderRequestBodyManager['buildStreamingChatBody']>
  ): OpenAiChatRequest {
    return this.requestBodies.buildStreamingChatBody(...args);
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
    // A job's grant is sized without the cache-write premium.
    if (this.promptCachePolicy === undefined || paygCall?.jobFunding !== undefined) {
      return executionOptions;
    }
    try {
      const armed = await this.promptCachePolicy.shouldCache({
        provider,
        model,
        toolsUnavailable:
          hasNativeToolCatalog(executionOptions) &&
          this.toolCatalogs.resolveNativeToolCatalog(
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
            !hasNativeToolCatalog(executionOptions)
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
      computeDefaultMaxTokensForProvider(
        provider,
        estimatePromptTokens(this.contextAssembly, context),
      )
    );
  }

  /**
   * Sends the provider the ceiling the hold paid for, never the one we asked for.
   *
   * A metered call always carries a limit, because thinking is output the user
   * pays for and settlement is capped at the hold: without one a model could
   * think past the money held (ADR-357). An unmetered hold leaves the options
   * alone, so the paths that deliberately let the model pick its own stop token
   * still do.
   */
  private applyPaygCeiling(
    hold: PaygHold,
    requestedMax: number,
    executionOptions: ExecutionOptions | undefined,
    threadSettings: ThreadSettings | undefined,
  ): ExecutionOptions | undefined {
    const held = Math.min(hold.maxOutputTokens, requestedMax);
    const sent = executionOptions?.maxOutputTokens ?? threadSettings?.maxTokens ?? undefined;
    const couldPassHold = hold.metered && (sent === undefined || sent > held);
    return hold.maxOutputTokens >= requestedMax && !couldPassHold
      ? executionOptions
      : {
          fastPathEnabled: false,
          applyShortResponseConstraint: false,
          ...executionOptions,
          maxOutputTokens: Math.min(held, sent ?? held),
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
    chargeId?: string,
  ): Promise<{ settledCost: number | undefined; recorded: Promise<void> }> {
    if (this.jobFundedHolds.has(hold)) {
      // The report writer books the call's tokens on the job (`DeepResearchReportFundingManager`).
      return { settledCost: undefined, recorded: Promise.resolve() };
    }
    let outcome: PaygFinalizeOutcome | undefined;
    let recorded: Promise<void> = Promise.resolve();
    try {
      outcome = await this.finalizePaygHold(hold, response);
    } finally {
      // A video storyboard is counted only once it has come to something (director-charges).
      recorded = countOrHold(() => {
        const counted = this.recordChokepointUsage(
          userId,
          response,
          settledHoldIds(hold, outcome),
          chargeId,
        );
        this.recordUnbilledThinking(
          userId,
          response,
          response.tokenContext ?? TokenLedgerContext.CHAT,
        );
        return counted;
      });
    }
    this.emitPaygClampedNotice(hold, threadId);
    return { settledCost: this.disclosableCostOf(hold, outcome), recorded };
  }

  /**
   * Gemini's hidden thinking when the call gave no answer: the provider bills it, no user does (ADR-250).
   * Written to its own record and nowhere else, so no hold, counter, price or invoice can read it. The
   * thinking of an answered call is in its output and is charged there (ADR-357), so none is left here.
   */
  private recordUnbilledThinking(
    userId: string,
    response: UnbilledThinkingSpend,
    context: string,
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
      answered: false,
    });
  }

  /** A stream that failed after the provider reported its usage: thinking only, no answer. */
  private recordFailedStreamThinking(error: unknown, userId: string, context: string): void {
    const spent = error instanceof Error ? this.thinkingOfFailedStreams.get(error) : undefined;
    if (spent !== undefined) {
      this.recordUnbilledThinking(userId, spent, context);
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
    // The vendor's own tools are counted from what its reply reports, never from what was allowed: a search the
    // model did not run is not charged. Searches settle at the search rate, code runs with the other tool calls.
    const vendor = vendorToolReportOf(response, VENDOR_TOOL_SOURCES_STORE_MAX);
    const codeRuns = billedCodeRuns(
      this.codeBillingByHold.get(hold) ?? VendorToolBilling.PER_USE,
      vendor.codeRuns,
    );
    const calls: VendorFinalizeCalls = {
      // Function turns only: plugin tool turns price at the tool-call rate, code runs at their own.
      toolCalls: response.toolTranscript?.turns.length ?? response.toolCalls?.length ?? 0,
      ...(vendor.searchCalls > 0 ? { searchCalls: vendor.searchCalls } : {}),
      ...(codeRuns > 0 ? { codeRuns } : {}),
    };
    const owner = this.vendorFeeByHold.get(hold);
    this.vendorFeeByHold.delete(hold);
    const fee =
      owner && unmeteredVendorFee(hold, owner, { searchCalls: vendor.searchCalls, codeRuns });
    if (fee) {
      void this.accessControlService.recordVendorToolFee(fee);
    }
    return this.accessControlService.finalizeCredit(hold, this.paygUsageOf(response), calls);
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
    chargeId?: string,
  ): Promise<void> {
    if (!userId) {
      return Promise.resolve();
    }
    return this.accessControlService.recordUsage({
      ...(chargeId === undefined ? {} : { chargeId }),
      userId,
      planId: null,
      inputTokens: response.inputTokens ?? 0,
      outputTokens: response.outputTokens ?? 0,
      ...(response.cachedPromptTokens === undefined
        ? {}
        : { cachedTokens: response.cachedPromptTokens }),
      ...(response.cacheCreationPromptTokens === undefined
        ? {}
        : { cacheWriteTokens: response.cacheCreationPromptTokens }),
      ...(response.reasoningTokens === undefined
        ? {}
        : { reasoningTokens: response.reasoningTokens }),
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
      return this.transport.callCloudProvider(
        provider,
        normalizeCloudOllamaModel(model),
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
      return this.transport.callLlamacpp(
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
    return this.transport.callCloudProvider(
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

  /**
   * Who reads text for a turn: the answering model, or, when the answering "model" makes a file,
   * a video or an image, the file writer. Reading a document part through a generator made one
   * artefact per part (ADR-312).
   */
  async textReaderFor(
    provider: string,
    model: string,
    userId: string,
  ): Promise<{ provider: string; model: string } | undefined> {
    return isGenerationProvider(provider)
      ? this.fileDispatch.firstFileWriter(userId)
      : { provider, model };
  }

  /** The file writers on this user's plan a step may ask a short question, local ones only on a local-only turn. */
  async fileWriters(userId: string): Promise<{ provider: string; model: string }[]> {
    return this.fileDispatch.fileWriters(userId, {
      localOnly: currentLocalOnlyTurn() !== undefined,
    });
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
      return this.fileDispatch.callFileGenerationService(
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
        directorModel: buildDirectorModel({
          context,
          routingMode,
          pickedModel: threadSettings?.pickedModel,
          callProvider: (...args) => this.callProvider(...args),
        }),
      });
    }
    if (provider.startsWith(IMAGE_PROVIDER_PREFIX)) {
      this.logger.debug('callProvider: routing to image service');
      return this.imageDispatch.callImageService(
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
   * `userId` and `surface` are required: an unattributable paid call is refused.
   * The work is in `InternalGenerateManager`.
   */
  async generateOnce(args: InternalGenerateArgs): Promise<InternalGenerateResponse> {
    return this.internalGenerate.generateOnce(args);
  }

  /** `generateOnce`, read from the provider as a stream (ADR-175). */
  async generateOnceStream(
    args: InternalGenerateArgs,
    options: InternalGenerateStreamOptions,
  ): Promise<InternalGenerateResponse> {
    return this.internalGenerate.generateOnceStream(args, options);
  }

  /** The second half of a caller-settled call (ADR-250): CHARGE or RELEASE the named hold. */
  async settleCallerGenerate(
    dto: InternalGenerateSettleDto,
  ): Promise<InternalGenerateSettleResponse> {
    return this.internalSettlement.settleCallerGenerate(dto);
  }

  private callOllama(
    ...args: Parameters<ProviderTransportManager['callOllama']>
  ): Promise<LlmResponse> {
    return this.transport.callOllama(...args);
  }

  /** A buffered cloud reply as an `LlmResponse`. Not private: specs reach it here. */
  parseCloudProviderResponse(
    ...args: Parameters<ProviderTransportManager['parseCloudProviderResponse']>
  ): LlmResponse {
    return this.transport.parseCloudProviderResponse(...args);
  }

  /** The Ollama Cloud agentic tool loop. It meters itself, turn by turn. */
  async runOllamaCloudToolLoop(
    ...args: Parameters<OllamaToolLoopManager['runOllamaCloudToolLoop']>
  ): Promise<LlmResponse> {
    return this.toolLoop.runOllamaCloudToolLoop(...args);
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
      if (isPaygRefusal(error)) {
        throw error;
      }
      const msg = error instanceof Error ? error.message : 'Unknown error';
      this.logger.warn(`Vision analysis failed, using original prompt: ${msg}`);
      return userText;
    }
  }

  private resolveOllamaConnectorBaseUrl(connectorBaseUrl: string, fallbackBaseUrl: string): string {
    return resolveOllamaConnectorBaseUrl(connectorBaseUrl, fallbackBaseUrl);
  }
}
