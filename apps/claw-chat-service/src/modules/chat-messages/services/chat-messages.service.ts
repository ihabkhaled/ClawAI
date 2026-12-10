import { HttpStatus, Injectable, Logger, OnModuleInit, Optional } from '@nestjs/common';

import { estimateTokensFromText } from '../utilities/token-estimator.utility';
import {
  classifyImageIntent,
  classifyVideoIntent,
  hasAttachedImageMime,
  MultimodalImageIntent,
  resolveImageCapabilityProvider,
  resolveVideoCapabilityProvider,
  VIDEO_AUTO_MODEL_BY_PROVIDER,
  VIDEO_AUTO_PROVIDER_ORDER,
} from '@claw/shared-utilities';
import { RabbitMQService, StructuredLogger } from '@claw/shared-rabbitmq';
import {
  type ContextSaveMode,
  EventPattern,
  LogLevel,
  Permission,
  type RouterTraceEvent,
  TokenLedgerContext,
  type TurnIntentKind,
} from '@claw/shared-types';
import {
  allowedModelKeys,
  hasPlanFeature,
  type PlanFeature,
  resolvePlanLimit,
  type UserEntitlements,
} from '@claw/shared-entitlements';
import { ModelExposureClient } from '../clients/model-exposure.client';
import { AttachmentInfoClient } from '../clients/attachment-info.client';
import { ImageGenerationLinkClient } from '../clients/image-generation-link.client';
import { SaveToContextManager } from '../managers/save-to-context.manager';
import {
  detectConfirmationLocale,
  renderSaveConfirmation,
} from '../utilities/save-confirmation.utility';
import {
  SAVE_TO_CONTEXT_MODEL,
  SAVE_TO_CONTEXT_PROVIDER,
} from '../constants/save-to-context.constants';
import type { SaveToContextOutcome } from '../types/save-to-context.types';
import { IMAGE_MIME_PREFIX } from '../constants/file-delivery.constants';
import type { AttachmentModalityFields } from '../types/attachment-modality.types';
import {
  attachmentModalityFields,
  buildAttachmentDigest,
} from '../utilities/attachment-modality.utility';
import { ResearchMode } from '../../../common/enums/research-mode.enum';
import { DerivedImageDescriptionStore } from './derived-image-description-store.service';
import { NarrationKind } from '../../../common/enums/narration-kind.enum';
import { NarrationService } from './narration.service';
import { ChatContextGatewayManager } from '../managers/chat-context-gateway.manager';
import { MediaLinkManager } from '../managers/media-link.manager';
import { MEDIA_LINK_HISTORY_LOOKBACK } from '../constants/media-link.constants';
import type { MediaLinkTurn, StoredMediaLink } from '../types/media-link-turn.types';
import {
  isFollowUpCandidate,
  keepingMediaLinks,
  pastedMediaCandidates,
  searchUrlsOfRun,
  storedMediaLinksOf,
  threadMediaLinks,
  withMediaLinkMetadata,
  withoutMediaLinks,
} from '../utilities/media-link.utility';
import { ResearchOrchestratorManager } from '../managers/research-orchestrator.manager';
import { AppConfig } from '../../../app/config/app.config';
import {
  classifyResearchWorkflow,
  recordGet,
  resolveExplicitFetchMode,
} from '../../../common/utilities';
import {
  FILE_FOLLOW_UP_PREFIXES,
  IMAGE_FOLLOW_UP_PREFIXES,
} from '../constants/follow-up-detection.constants';
import { isFollowUpPhrase } from '../utilities/follow-up-phrase.utility';
import {
  bestOfNLabTargets,
  compareLabTargets,
  listedLabTargets,
  pipelineLabTargets,
  selectedLabTargets,
} from '../utilities/lab-model-target.utility';
import { runAsLabRun, runAsLabRunKeepingStandInPrices } from '../utilities/lab-run.utility';
import type { LabModelTarget } from '../types/lab-run.types';
import { ChatMessagesRepository } from '../repositories/chat-messages.repository';
import { type CursorPaginatedResult } from '../types/chat-messages.types';
import { ChatThreadsRepository } from '../../chat-threads/repositories/chat-threads.repository';
import { ContextReceiptService } from '../../context-receipts/services/context-receipt.service';
import { receiptFromAssembledContext } from '../../../common/utilities/receipt-from-context.utility';
import { trimTrailingSlashes } from '../../../common/utilities/trim-trailing-slashes.utility';
import { ChatExecutionManager } from '../managers/chat-execution.manager';
import { ContextAssemblyManager } from '../managers/context-assembly.manager';
import { ConsensusExecutionManager } from '../managers/consensus-execution.manager';
import { AnswerRepairManager } from '../managers/answer-repair.manager';
import { TaskDecompositionManager } from '../managers/task-decomposition.manager';
import { BestOfNManager } from '../managers/best-of-n.manager';
import { CostEnsembleManager } from '../managers/cost-ensemble.manager';
import { EscalationChainManager } from '../managers/escalation-chain.manager';
import { ParallelExecutionManager } from '../managers/parallel-execution.manager';
import { VerifierManager } from '../managers/verifier.manager';
import { PipelineManager } from '../managers/pipeline.manager';
import { RolePackManager } from '../managers/role-pack.manager';
import { routerTraceEmittedSchema } from '../dto/router-trace.dto';
import { TurnClientStore } from '../repositories/turn-client.store';
import { currentClientKind, runWithClientSurface } from '../utilities/client-surface.utility';
import { RouterTraceStreamService } from './router-trace-stream.service';
import { RuntimeV2LoopManager } from '../managers/runtime-v2-loop.manager';
import { ZeroRetentionService } from './zero-retention.service';
import { THREAD_HISTORY_FETCH_LIMIT, VIDEO_PROVIDER_PREFIX } from '../../../common/constants';
import { ModelContextWindowClient } from '../clients/model-context-window.client';
import { ChatStreamService } from './chat-stream.service';
import { AccessControlService } from './access-control.service';
import { PastedLinkAbuseService } from './pasted-link-abuse.service';
import {
  keepsRoutedImageProvider,
  selectImageEditor,
} from '../utilities/image-editor-selection.utility';
import { readMaskFileId } from '../utilities/image-mask-refusal.utility';
import { type CreateMessageDto } from '../dto/create-message.dto';
import { type ResearchRunResponse } from '../types/research.types';
import type { CrawlRetrievalContext, CrawlRetrievalPage } from '../types/crawl-retrieval.types';
import {
  type ResearchTranscript,
  type ResearchTranscriptSource,
} from '../types/research-transcript.types';
import {
  type AttachmentTurn,
  type UserMessageMetadata,
} from '../types/user-message-metadata.types';
import { type MessageQuoteInput } from '../dto/quote-fields.dto';
import { type RegenerateMessageDto } from '../dto/regenerate-message.dto';
import { resolveRegenerateRouting } from '../utilities/regenerate-routing.utility';
import {
  currentLocalOnlyTurn,
  isLocalOnlyMode,
  localOnlyTurnOf,
  runInLocalOnlyScope,
} from '../utilities/local-only-turn.utility';
import { routedAnswerTargets } from '../utilities/routed-answer-targets.utility';
import {
  bestOfNChoices,
  cloudChoices,
  compareChoices,
  listedChoices,
  pipelineChoices,
  singlePickChoices,
} from '../utilities/local-only-lab.utility';
import {
  LOCAL_ONLY_BLOCKED_CODE,
  LOCAL_ONLY_LAB_REFUSED_MESSAGE,
  LOCAL_ONLY_LAB_REFUSED_MESSAGE_KEY,
} from '../constants/local-only.constants';
import { isLocalRuntimeProvider } from '../utilities/local-runtime-model.utility';
import type { LocalOnlyTurn } from '../types/local-only.types';
import { type MessageQuote } from '../types/message-quote.types';
import { type StoredContextMetadata } from '../types/message-citation.types';
import { normaliseCitationMarkers, toStoredCitations } from '../utilities/stored-citations.utility';
import { buildResearchConversation } from '../utilities/research-conversation.utility';
import { ResearchWorkflow } from '../../../common/enums/research-workflow.enum';
import { detectPromptUrls } from '../../../common/utilities/prompt-url.utility';
import { userTypedLinkUrls } from '../../../common/utilities/user-link-url.utility';
import { userTypedMediaUrls } from '../../../common/utilities/user-media-url.utility';
import { RESEARCH_CONVERSATION_MAX_MESSAGES } from '../../../common/constants/research-gate.constants';
import { fetchStrategiesOf } from '../utilities/research-orchestration.utility';
import { gatewayRun } from '../utilities/research-gateway.utility';
import { type ContextSaveDecision, type ContextSaveRecord } from '../types/context-save.types';
import { ContextSaveOrchestratorManager } from '../managers/context-save-orchestrator.manager';
import { hasContextSave, withContextSaveNote } from '../utilities/context-save-note.utility';
import {
  SEARCH_CONTINUATION_NOTE_EMPTY,
  SEARCH_CONTINUATION_NOTE_FOUND,
  SEARCH_CONTINUATION_NOTE_OFF,
  SEARCH_NOT_AVAILABLE_NOTE,
} from '../constants/search-continuation.constants';
import { SearchContinuationManager } from '../managers/search-continuation.manager';
import { MODEL_RESEARCH_NOTE_LIMIT } from '../constants/model-research.constants';
import {
  vettedRequestQuery,
  withoutResearchAbility,
  withoutResearchRequest,
  withResearchAbility,
} from '../utilities/model-research-request.utility';
import { LongInputReaderManager } from '../managers/long-input-reader.manager';
import { LongOutputManager } from '../managers/long-output.manager';
import type { LongInputResult, StopScope } from '../types/long-input.types';
import type {
  AnswerContext,
  ContinuedAnswer,
  PendingSearch,
  PromisedSearchGate,
  PromisedSearchTurn,
  SearchContinuationRecord,
} from '../types/search-continuation.types';
import {
  chosenResearchProvider,
  userAllowedWeb,
  withPromisedSearch,
} from '../utilities/search-continuation.utility';
import { stoppedSearchAnswer } from '../utilities/stopped-search-answer.utility';
import { openStopScope } from '../utilities/stop-scope.utility';
import { StreamCancellationService } from './stream-cancellation.service';
import { conversationProvenance } from '../utilities/research-url-provenance.utility';
import type { ResearchConversationContext } from '../types/research-orchestration.types';
import { latestUserTurnText } from '../utilities/quoted-turn.utility';
import {
  asksAboutThisPlatform,
  buildSelfInspectIntent,
} from '../utilities/platform-identity.utility';
import { type ConsensusMessageDto } from '../dto/consensus-message.dto';
import { type EscalationChainMessageDto } from '../dto/escalation-chain-message.dto';
import { type RepairMessageDto } from '../dto/repair-message.dto';
import { type DecomposeTaskDto } from '../dto/decompose-task.dto';
import { type BestOfNMessageDto } from '../dto/best-of-n-message.dto';
import { type CostEnsembleMessageDto } from '../dto/cost-ensemble-message.dto';
import { type ListMessagesQueryDto } from '../dto/list-messages-query.dto';
import {
  type LlmResponse,
  type MessageRoutedData,
  type ResearchExecutionSummary,
  type RouteRoadmap,
  type StoredProgressSummaryStep,
  type ThreadSettings,
} from '../types/execution.types';
import { type ConsensusResponse } from '../types/consensus.types';
import { type EscalationChainResponse } from '../types/escalation-chain.types';
import { type AnswerRepairResponse } from '../types/answer-repair.types';
import { type TaskDecompositionResponse } from '../types/task-decomposition.types';
import { type BestOfNResponse } from '../types/best-of-n.types';
import { type CostEnsembleResponse } from '../types/cost-ensemble.types';
import { type VerifyResponse } from '../types/verifier.types';
import {
  type ParallelCriticConfig,
  type ParallelJudgeConfig,
  type ParallelResponse,
} from '../types/parallel.types';
import { type PipelineResponse } from '../types/pipeline.types';
import { type RolePackResponse } from '../types/role-pack.types';
import { type ParallelMessageDto } from '../dto/parallel-message.dto';
import { type VerifyMessageDto } from '../dto/verify-message.dto';
import { type PipelineMessageDto } from '../dto/pipeline-message.dto';
import {
  orchestrationThreadTitle,
  resolveOrchestrationThread,
} from '../utilities/orchestration-thread.utility';
import { type RolePackMessageDto } from '../dto/role-pack-message.dto';
import {
  BusinessException,
  EntityNotFoundException,
  PickedModelFailedException,
} from '../../../common/errors';
import type { SuggestedModel } from '../types/picked-model-fallback.types';
import { findPrecedingUserMessage } from '../utilities/regeneration-target.utility';
import type { MessageRoutedProgress } from '../types/message-routed-progress.types';
import { buildUserMessageMetadata } from '../utilities/user-message-metadata.utility';
import type { MessageCompletedOutcomeOverrides } from '../types/message-completed-outcome.types';
import type { ResolvedMessageRouting } from '../types/message-routing.types';
import type { ResearchIntentOptions } from '../types/research-intent-options.types';
import {
  type ChatMessage,
  type ChatThread,
  MessageRole,
  Prisma,
  RoutingMode,
} from '../../../generated/prisma';
import { THREAD_TITLE_SCAN_LIMIT } from '../../chat-threads/constants/thread-title.constants';
import { deriveThreadTitle } from '../../chat-threads/utilities/derive-thread-title.utility';
import type { AssembledContext } from '../types/context.types';
import { MAX_STORED_REASONING_CHARS } from '../constants/stored-reasoning.constants';
import { IMAGE_MASK_REFUSAL_METADATA_TYPE } from '../constants/image-mask-refusal.constants';
import {
  HELPER_VISION_PLAN_FEATURE,
  PLAN_FEATURE_REFUSAL_METADATA_TYPE,
} from '../constants/plan-feature-refusal.constants';
import {
  MESSAGE_EDIT_UNCHANGED_CODE,
  MESSAGE_EDIT_UNCHANGED_MESSAGE_KEY,
  MESSAGE_NOT_EDITABLE_CODE,
  MESSAGE_NOT_EDITABLE_MESSAGE_KEY,
  REGENERATION_TARGET_MISSING_CODE,
  REGENERATION_TARGET_MISSING_MESSAGE_KEY,
} from '../constants/message-edit.constants';
import { type SearchMessagesQueryDto } from '../dto/search-messages-query.dto';
import { type InThreadSearchMatch } from '../types/in-thread-search.types';
import { buildSearchSnippet } from '../utilities/search-snippet.utility';
import { pickedModelSubstitutesField } from '../utilities/picked-model-fallback.utility';
import { MediaKind } from '../enums/media-kind.enum';
import { linkMedia } from '../utilities/media-gateway.utility';
import {
  buildToolMetaPart,
  imageGenerationIds,
  mediaGenerationIds,
} from '../utilities/media-metadata.utility';
import { pluginRefsFor, withPluginRefs } from '../utilities/plugin-refs.utility';
import {
  namedModelFields,
  withNamedModelNotice,
  withNamedModelPrompt,
} from '../utilities/named-model.utility';
import { fileWriterField, rerouteFileFollowUp } from '../utilities/file-writer.utility';
import {
  authoritativeTurnIntent,
  buildTurnIntentMetaPart,
  previousTurnKind,
  turnIntentField,
  withTurnIntent,
} from '../utilities/turn-intent.utility';
import { routingRefusalField } from '../utilities/routing-refusal.utility';
import {
  assertNotPrivacyRefused,
  privacyFirstRefusal,
} from '../utilities/privacy-first-refusal.utility';
import { IMAGE_TURN_INTENTS, PREVIOUS_TURN_LOOKBACK } from '../constants/turn-intent.constants';
import type { PreviousTurnAnchor, PreviousTurnKind } from '../types/turn-intent.types';
import {
  redactProviderText,
  sanitizeUserFacingErrorMessage,
} from '../utilities/provider-http-failure.utility';
import { PROVIDER_REQUEST_FAILED_MESSAGE } from '../constants/provider-credit.constants';
import {
  isTrivialUserText,
  resolveRoutingContent,
} from '../utilities/attachment-only-turn.utility';

@Injectable()
export class ChatMessagesService implements OnModuleInit {
  private readonly logger = new Logger(ChatMessagesService.name);
  private readonly structuredLogger: StructuredLogger;

  constructor(
    private readonly chatMessagesRepository: ChatMessagesRepository,
    private readonly chatThreadsRepository: ChatThreadsRepository,
    private readonly chatExecutionManager: ChatExecutionManager,
    private readonly contextAssemblyManager: ContextAssemblyManager,
    private readonly parallelExecutionManager: ParallelExecutionManager,
    private readonly consensusExecutionManager: ConsensusExecutionManager,
    private readonly escalationChainManager: EscalationChainManager,
    private readonly answerRepairManager: AnswerRepairManager,
    private readonly taskDecompositionManager: TaskDecompositionManager,
    private readonly bestOfNManager: BestOfNManager,
    private readonly costEnsembleManager: CostEnsembleManager,
    private readonly verifierManager: VerifierManager,
    private readonly pipelineManager: PipelineManager,
    private readonly rolePackManager: RolePackManager,
    private readonly chatStreamService: ChatStreamService,
    private readonly routerTraceStream: RouterTraceStreamService,
    private readonly rabbitMQService: RabbitMQService,
    private readonly contextReceiptService: ContextReceiptService,
    private readonly accessControlService: AccessControlService,
    private readonly runtimeV2LoopManager: RuntimeV2LoopManager,
    private readonly researchOrchestrator: ResearchOrchestratorManager,
    private readonly narration: NarrationService,
    // Optional so hand-built specs keep their shape. Without it a turn is
    // routed with no attachment signal — exactly the pre-batch-8 behaviour.
    @Optional() private readonly attachmentInfo?: AttachmentInfoClient,
    // Optional for the same reason. Absent → "save this as memory" is an
    // ordinary chat turn, as before owner feature 11.
    @Optional() private readonly saveToContext?: SaveToContextManager,
    // Optional for the same reason. Absent → the image row's
    // `assistantMessageId` stays null, as before batch 10a closed.
    @Optional() private readonly imageGenerationLink?: ImageGenerationLinkClient,
    // Before zeroRetention, which was added after it: specs build this service positionally, and a new
    // optional dependency in the middle shifts every argument after it.
    @Optional() private readonly contextSaveOrchestrator?: ContextSaveOrchestratorManager,
    // Optional for the same reason. Absent → `X-Claw-Zero-Retention` is
    // ignored and every turn is kept, as before F055.
    @Optional() private readonly zeroRetention?: ZeroRetentionService,
    // Optional for the same reason. Absent → the planner's attachment digest
    // has no vision-helper descriptions (ADR-152), only OCR and extracted text.
    @Optional() private readonly derivedDescriptions?: DerivedImageDescriptionStore,
    // Optional for the same reason. Absent → a reply that only promises a search is kept as the answer.
    @Optional() private readonly searchContinuation?: SearchContinuationManager,
    // Optional for the same reason. Absent → an oversized file is answered from its fitted cut, as before ADR-231.
    @Optional() private readonly longInputReader?: LongInputReaderManager,
    // Optional for the same reason. Absent → an answer cut by the output limit stays cut.
    @Optional() private readonly longOutput?: LongOutputManager,
    // Optional for the same reason, and last for the same reason. Absent → usage
    // rows of routed answers name no app.
    @Optional() private readonly turnClients?: TurnClientStore,
    // Added after it, so it is last. Absent → pasted internal links count as no abuse signal.
    @Optional() private readonly pastedLinkAbuse?: PastedLinkAbuseService,
    // Last for the same reason. Absent → a Stop pressed while a promised search is checked or run is not heard here.
    @Optional() private readonly streamCancellation?: StreamCancellationService,
    // Last for the same reason. Absent → pasted video and post links are not read (ADR-271).
    @Optional() private readonly mediaLinks?: MediaLinkManager,
    @Optional() private readonly contextGateway?: ChatContextGatewayManager,
  ) {
    this.structuredLogger = new StructuredLogger(
      this.rabbitMQService,
      'chat-service',
      EventPattern.LOG_SERVER,
      ChatMessagesService.name,
    );
  }

  async onModuleInit(): Promise<void> {
    await this.subscribeToEvents();
  }

  async createMessage(
    userId: string,
    dto: CreateMessageDto,
    userToken: string,
    zeroRetention?: boolean,
  ): Promise<ChatMessage> {
    this.logger.log(`createMessage: starting for user ${userId} in thread ${dto.threadId}`);
    const thread = await this.getThreadForMessage(dto.threadId, userId);
    const routing = this.resolveRoutingParams(dto, thread);
    this.logResolvedRouting(dto, routing);

    // Backend enforcement: reject a forbidden manually-selected model and a
    // user whose daily quota is exhausted, before any work is done. The
    // returned entitlements feed AUTO-mode router gating below. Research mode
    // additionally requires the plan-level allowResearchMode unlock.
    const entitlements = await this.assertSendAccess(
      userId,
      dto,
      thread,
      routing.forcedProvider,
      routing.forcedModel,
    );
    this.reportPastedLinks(userId, dto.content, dto.researchMode);
    const quotes = await this.resolveQuotes(dto.threadId, dto.quotes);

    const message = await this.openTurn(
      userId,
      dto,
      routing.effectiveRoutingMode,
      quotes,
      entitlements,
      zeroRetention,
    );
    const publish = await this.buildCreatedPublisher(message, userId, dto, routing, entitlements);

    if (await this.isPlainSend(dto)) {
      publish();
      return message;
    }

    // Research runs AFTER the request returns.
    //
    // It used to run inside this POST, which put the whole plan -> crawl ->
    // re-plan -> search sequence under nginx's 60-second limit and a 30-second
    // client timeout, so a real crawl could never finish. The user row is
    // stored and returned at once; the work streams as narration meanwhile.
    //
    // The publish is in `finally`: whatever research does - fails, throws,
    // times out - the turn still reaches the answering model, or the UI would
    // wait for an answer that never comes.
    // On a local-only send or thread the research planner asks local models only.
    void runInLocalOnlyScope(
      localOnlyTurnOf(routing.effectiveRoutingMode, thread.routingMode, []),
      () =>
        this.runResearchThenPublish(
          userId,
          userToken,
          dto,
          message,
          quotes,
          routing.forcedProvider,
          routing.forcedModel,
          publish,
          (fileIds) =>
            this.buildCreatedPublisher(message, userId, { ...dto, fileIds }, routing, entitlements),
        ),
    );

    return message;
  }

  // ADR-233: only what the user typed, never quotes, files or model output. Never delays the turn.
  private reportPastedLinks(
    userId: string,
    content: string,
    researchMode: ResearchMode | undefined,
  ): void {
    void this.pastedLinkAbuse?.report({ userId, content, researchMode });
  }

  private logResolvedRouting(dto: CreateMessageDto, routing: ResolvedMessageRouting): void {
    this.logger.debug(
      `createMessage: resolved routing mode=${routing.effectiveRoutingMode}, provider=${routing.forcedProvider ?? 'auto'}, model=${routing.forcedModel ?? 'auto'}, research=${dto.researchMode ?? ResearchMode.NONE}`,
    );
  }

  // A message that COMMANDS a page to be read ("crawl <url>") still goes through
  // the research path with research off; `runResearchForIntent` re-checks the plan.
  // So does one with link work: reading or watching a video or post takes time.
  private async isPlainSend(dto: CreateMessageDto): Promise<boolean> {
    const researchOff = dto.researchMode === undefined || dto.researchMode === ResearchMode.NONE;
    return (
      researchOff &&
      resolveExplicitFetchMode(dto.content) === null &&
      !asksAboutThisPlatform(dto.content) &&
      !(await this.hasLinkWork(dto.threadId, dto.content))
    );
  }

  /** A link to read in the text, or one the thread only read that this message may need to see. */
  private async hasLinkWork(threadId: string, text: string): Promise<boolean> {
    if (this.mediaLinks === undefined) {
      return false;
    }
    if (pastedMediaCandidates(text).length > 0) {
      return true;
    }
    try {
      return (await this.earlierMediaLinks(threadId)).some(isFollowUpCandidate);
    } catch (error: unknown) {
      this.logger.warn(`hasLinkWork: ${error instanceof Error ? error.message : 'error'}`);
      return false;
    }
  }

  private async earlierMediaLinks(
    threadId: string,
    exceptMessageId?: string,
  ): Promise<StoredMediaLink[]> {
    const recent = await this.chatMessagesRepository.findRecentByThreadId(
      threadId,
      MEDIA_LINK_HISTORY_LOOKBACK,
    );
    return threadMediaLinks(recent.filter((row) => row.id !== exceptMessageId).reverse());
  }

  private planHasVision(entitlements: UserEntitlements | null): boolean {
    return entitlements === null ? false : hasPlanFeature(entitlements, HELPER_VISION_PLAN_FEATURE);
  }

  private async openTurn(
    userId: string,
    dto: CreateMessageDto,
    routingMode: RoutingMode,
    quotes: MessageQuote[] | undefined,
    entitlements: UserEntitlements | null,
    zeroRetention: boolean | undefined,
  ): Promise<ChatMessage> {
    this.chatStreamService.emitRequestAccepted(dto.threadId);
    // A fresh work log for this turn; the previous turn's log is already stored
    // on its answer.
    await this.narration.reset(dto.threadId);

    const message = await this.storeUserMessage(userId, dto, routingMode, quotes, entitlements);

    this.logger.log(`createMessage: created message ${message.id} in thread ${dto.threadId}`);
    // Marked before the turn is published, so the consumer that answers it
    // always sees the mark (F055).
    await this.markZeroRetentionTurn(zeroRetention, dto.threadId, message.id);
    this.logMessageCreated(userId, dto.threadId, message.id);
    return message;
  }

  private async storeUserMessage(
    userId: string,
    dto: CreateMessageDto,
    routingMode: RoutingMode,
    quotes: MessageQuote[] | undefined,
    entitlements: UserEntitlements | null,
  ): Promise<ChatMessage> {
    const message = await this.chatMessagesRepository.createUserMessageWithinDailyLimit(
      userId,
      {
        threadId: dto.threadId,
        role: 'USER',
        content: dto.content,
        routingMode,
        metadata: this.buildMessageMetadata(dto, null, quotes),
      },
      entitlements === null
        ? null
        : resolvePlanLimit(entitlements, (limits) => limits.messagesPerDay),
    );
    if (!message) {
      throw new BusinessException(
        'Daily message limit exceeded',
        'PLAN_DAILY_MESSAGE_LIMIT_EXCEEDED',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    return message;
  }

  private async buildCreatedPublisher(
    message: ChatMessage,
    userId: string,
    dto: CreateMessageDto,
    routing: ResolvedMessageRouting,
    entitlements: UserEntitlements | null,
  ): Promise<() => void> {
    // What the attachments need a model to read, so AUTO ranks by modality
    // fit (multimodal batch 8). Bounded; no attachments → no fields.
    const modality = await this.resolveAttachmentModality(userId, dto.fileIds, async () =>
      Promise.resolve(this.planHasVision(entitlements)),
    );
    const previous = await this.previousTurnKindField(message);
    // Saved before the event goes out: the answer has no token to read it from.
    await this.turnClients?.remember(message.id);
    return (): void =>
      this.publishMessageCreatedForPlan(message, userId, routing, entitlements, {
        ...modality,
        ...previous,
      });
  }

  /**
   * `{ previousTurnKind }` for message.created (ADR-218): what the answer before this user
   * turn was, so routing's intent model reads "make it blue" after a picture as an edit.
   * `{}` when it cannot be read: routing then decides from the message alone.
   */
  private async previousTurnKindField(
    turn: PreviousTurnAnchor,
  ): Promise<{ previousTurnKind?: PreviousTurnKind }> {
    try {
      const recent = await this.chatMessagesRepository.findRecentByThreadId(
        turn.threadId,
        PREVIOUS_TURN_LOOKBACK,
      );
      const before = recent
        .filter((row) => row.id !== turn.id && row.createdAt <= turn.createdAt)
        .reverse();
      return { previousTurnKind: previousTurnKind(before) };
    } catch (error: unknown) {
      this.logger.warn(
        `previousTurnKindField: not read for ${turn.id} - ${error instanceof Error ? error.message : 'error'}`,
      );
      return {};
    }
  }

  private publishMessageCreatedForPlan(
    message: ChatMessage,
    userId: string,
    routing: ResolvedMessageRouting,
    entitlements: UserEntitlements | null,
    modality: AttachmentModalityFields & { previousTurnKind?: PreviousTurnKind },
  ): void {
    this.publishMessageCreated(
      message,
      userId,
      routing.effectiveRoutingMode,
      routing.forcedProvider,
      routing.forcedModel,
      entitlements ? allowedModelKeys(entitlements) : [],
      // Travels with the event so the router can tell an ALLOW_ALL plan, which
      // sends an empty list as a fast path, from a restricted plan whose list is
      // genuinely empty and therefore grants nothing.
      entitlements?.modelAccessMode,
      // A cost-class plan (Free, Starter) has no model list: without its classes routing
      // could offer it no substitute and no AUTO candidate (2026-11-23).
      entitlements?.allowedCostClasses ?? [],
      // The free plan's price limit for AUTO routing (ADR-162). Absent means no limit.
      entitlements?.freeCreditMaxModelOutputMicroUsd ?? null,
      modality,
    );
  }

  // Research failing, throwing or timing out must never stop the turn reaching
  // the answering model, so the publish is in `finally`.
  private async runResearchThenPublish(
    userId: string,
    userToken: string,
    dto: CreateMessageDto,
    message: ChatMessage,
    quotes: MessageQuote[] | undefined,
    forcedProvider: string | undefined,
    forcedModel: string | undefined,
    publish: () => void,
    republish: (fileIds: string[]) => Promise<() => void>,
  ): Promise<void> {
    let publisher = publish;
    try {
      const run = await this.researchTurn(
        userId,
        userToken,
        dto,
        message,
        quotes,
        forcedProvider,
        forcedModel,
      );
      // A video downloaded for this turn is an attachment of it, so routing must know.
      const metadata = this.buildMessageMetadata(dto, run, quotes);
      const fileIds = await this.readTurnLinks(userId, message, dto.content, metadata, run);
      if (fileIds.length > 0) {
        publisher = await republish([...(dto.fileIds ?? []), ...fileIds]);
      }
    } catch (error) {
      this.logger.warn(
        `createMessage: preparing ${message.id} failed - answering as sent: ${(error as Error).message}`,
      );
    } finally {
      if (!(await this.wasSuperseded(message.id, dto.content))) {
        publisher();
      }
    }
  }

  /** True once the message was edited or removed while slow work ran: the turn then belongs to the edit. */
  private async wasSuperseded(messageId: string, content: string): Promise<boolean> {
    try {
      const current = await this.chatMessagesRepository.findById(messageId);
      return current === null || (current?.content ?? content) !== content;
    } catch (error: unknown) {
      this.logger.warn(`wasSuperseded: ${error instanceof Error ? error.message : 'error'}`);
      return false;
    }
  }

  private async researchTurn(
    userId: string,
    userToken: string,
    dto: CreateMessageDto,
    message: ChatMessage,
    quotes: MessageQuote[] | undefined,
    forcedProvider: string | undefined,
    forcedModel: string | undefined,
  ): Promise<ResearchRunResponse | null> {
    try {
      const run = await this.runResearchIfRequested(
        userId,
        userToken,
        dto,
        dto.threadId,
        forcedProvider,
        forcedModel,
      );
      if (run !== null && !(await this.wasSuperseded(message.id, dto.content))) {
        const metadata = this.buildMessageMetadata(dto, run, quotes);
        await this.chatMessagesRepository.updateMetadata(
          message.id,
          (metadata ?? {}) as Prisma.InputJsonValue,
        );
      }
      return run;
    } catch (error) {
      this.logger.warn(
        `createMessage: research failed for ${message.id} - answering without it: ${(error as Error).message}`,
      );
      await this.narration.append(dto.threadId, { kind: NarrationKind.RESEARCH_FAILED });
      return null;
    }
  }

  /**
   * Reads the video and post links of one turn (pasted, and the top search results) and stores them on the user
   * message. Returns the videos downloaded to be watched. Never throws: a link never stops the answer (ADR-271).
   */
  private async readTurnLinks(
    userId: string,
    message: ChatMessage,
    text: string,
    metadata: object | undefined,
    run: ResearchRunResponse | null,
    ownLinks: readonly StoredMediaLink[] = [],
  ): Promise<string[]> {
    const manager = this.mediaLinks;
    const searchUrls = searchUrlsOfRun(run);
    if (manager === undefined) {
      return [];
    }
    try {
      const earlier = await this.earlierMediaLinks(message.threadId, message.id);
      const pasted = pastedMediaCandidates(text);
      if (pasted.length === 0 && searchUrls.length === 0 && !earlier.some(isFollowUpCandidate)) {
        return [];
      }
      const turn = await manager.prepare({
        userId,
        threadId: message.threadId,
        text,
        searchUrls,
        known: earlier,
        // A link the edit removed from the message is gone with it.
        reusable: ownLinks,
      });
      return await this.storeTurnLinks(message.id, text, metadata, turn);
    } catch (error: unknown) {
      this.logger.warn(
        `readTurnLinks: not read for ${message.id} - ${error instanceof Error ? error.message : 'error'}`,
      );
      return [];
    }
  }

  /** Writes the read links on the user message, unless it was edited or removed meanwhile. */
  private async storeTurnLinks(
    messageId: string,
    text: string,
    metadata: object | undefined,
    turn: MediaLinkTurn,
  ): Promise<string[]> {
    if (turn.links.length === 0 || (await this.wasSuperseded(messageId, text))) {
      return [];
    }
    const current = await this.chatMessagesRepository.findById(messageId);
    await this.chatMessagesRepository.updateMetadata(
      messageId,
      keepingMediaLinks(
        current?.metadata,
        withMediaLinkMetadata(metadata, turn.links, turn.fileIds),
      ) as Prisma.InputJsonValue,
    );
    return turn.fileIds;
  }

  // Resolves plan-feature requirements for a single-message send and asserts
  // them against the user's entitlements. Returns the resolved entitlements
  // (or null when failing open). Throws PLAN_FEATURE_DISABLED if research is
  // requested but the user's plan does not unlock it.
  private async assertSendAccess(
    userId: string,
    dto: CreateMessageDto,
    thread: ChatThread,
    forcedProvider: string | undefined,
    forcedModel: string | undefined,
  ): Promise<Awaited<ReturnType<AccessControlService['assertCanSendMessage']>>> {
    // AUTO is deliberately NOT a research request. The composer sends AUTO on
    // every message, so demanding the paid unlock here rejected every free-plan
    // message with PLAN_FEATURE_DISABLED. AUTO is resolved later, and the plan
    // is consulted there: no unlock simply means it resolves to NONE.
    const requireFeature: PlanFeature | undefined =
      dto.researchMode !== undefined &&
      dto.researchMode !== ResearchMode.NONE &&
      dto.researchMode !== ResearchMode.AUTO
        ? 'allowResearchMode'
        : undefined;
    // The prompt is charged against the allowance BEFORE the provider is
    // called. Only the user's own text is counted here — the assembled context
    // is not known yet — so this is a floor on the true prompt cost, not a
    // guess at the reply's. It is enough to refuse someone who cannot afford
    // to ask at all, which is the case that used to overrun.
    const entitlements = await this.accessControlService.assertCanSendMessage(userId, {
      provider: forcedProvider,
      model: forcedModel,
      promptTokens: estimateTokensFromText(dto.content),
      ...(requireFeature ? { requireFeature } : {}),
    });
    // Defense-in-depth — also gate the RESEARCH_USE RBAC permission when the
    // research toggle is set. Matches the compare-path gate in
    // assertCompareAccess so a direct API call cannot bypass the matrix.
    if (requireFeature !== undefined) {
      await this.accessControlService.assertResearchAccess(userId);
    }
    await this.assertThreadReviewAccess(userId, thread);
    return entitlements;
  }

  private async assertThreadReviewAccess(userId: string, thread: ChatThread): Promise<void> {
    if (thread.judgeEnabled !== true) {
      return;
    }
    const features: PlanFeature[] = ['allowJudgeMode'];
    if (thread.criticEnabled === true) {
      features.push('allowCriticReview');
    }
    await this.accessControlService.assertCanSendMessage(userId, { requireFeature: features });
    await this.accessControlService.assertCanSendMessage(userId, {
      requirePermission: Permission.JUDGE_USE,
    });
  }

  // Centralized research-mode gate for the 9 orchestration entry points
  // (consensus, escalation-chain, repair, verify, decompose, best-of-n,
  // cost-ensemble, role-pack, pipeline). Combines the plan-level
  // allowResearchMode unlock with the RESEARCH_USE permission so a USER
  // without either is rejected with a 403 before any enricher hop runs.
  // No-op when researchMode is NONE / undefined, so v1 callers are unaffected.
  // Returns the mode the run may use. AUTO on a plan without research is not a
  // request for it, so it becomes NONE: research-service would refuse it with
  // PLAN_FEATURE_DISABLED and the run would carry a research-failed warning.
  private async gateOrchestrationResearch(
    userId: string,
    researchMode: ResearchMode | undefined,
  ): Promise<ResearchMode | undefined> {
    if (researchMode === undefined || researchMode === ResearchMode.NONE) {
      return researchMode;
    }
    if (researchMode === ResearchMode.AUTO) {
      return (await this.accessControlService.hasResearchAccess(userId))
        ? researchMode
        : ResearchMode.NONE;
    }
    await this.accessControlService.assertResearchAccess(userId);
    return researchMode;
  }

  /** The lab request with its research mode gated; the same object when nothing changed. */
  private async withGatedResearch<T extends { researchMode?: ResearchMode | undefined }>(
    userId: string,
    dto: T,
  ): Promise<T> {
    const researchMode = await this.gateOrchestrationResearch(userId, dto.researchMode);
    return researchMode === dto.researchMode ? dto : { ...dto, researchMode };
  }

  private async runResearchIfRequested(
    userId: string,
    userToken: string,
    dto: CreateMessageDto,
    threadId: string,
    forcedProvider: string | undefined,
    forcedModel: string | undefined,
  ): Promise<ResearchRunResponse | null> {
    // No research_started here. AUTO is only decided inside runResearchForIntent,
    // and announcing a start that then resolves to NONE leaves the UI showing
    // "researching" forever — there is no completion event to follow it.
    //
    // An attachment-only send has nothing to search for: the voice note or
    // document IS the question, and a web search on "" or "." would only
    // spend a research run and hand the model noise.
    if (isTrivialUserText(dto.content)) {
      this.logger.log(`research: skipped for thread ${threadId} — no typed text to research`);
      return null;
    }
    return this.runResearchForIntent(userId, userToken, threadId, dto.content, {
      mode: dto.researchMode,
      providerId: dto.researchProviderId,
      forcedProvider,
      forcedModel,
      fileIds: dto.fileIds,
    });
  }

  /**
   * AUTO research: an AI decides whether and how to use the web, and the steps
   * are narrated as they happen. See ResearchOrchestratorManager.
   *
   * The plan is checked FIRST. AUTO deliberately skips the PLAN_FEATURE_DISABLED
   * 403 an explicit mode raises, so this is the only place a plan without the
   * research unlock is kept off the web - crawl included, since crawling and
   * research are both behind that plan gate. It used to be checked after a URL
   * shortcut, which was harmless only while research-service 403'd every
   * non-admin anyway.
   */
  private async runAutoResearch(
    userId: string,
    userToken: string,
    threadId: string,
    intent: string,
    options: {
      providerId?: string;
      forcedProvider?: string;
      forcedModel?: string;
      fileIds?: readonly string[];
    },
  ): Promise<ResearchRunResponse | null> {
    if (!(await this.accessControlService.hasResearchAccess(userId))) {
      return null;
    }
    // "Listen to this clip and research the person mentioned": the planner
    // sees a SHORT digest of the attachments' derived text (multimodal batch 8).
    const attachmentDigest = await this.attachmentDigest(userId, options.fileIds);
    const { conversation, knownAddresses } = await this.researchConversation(
      userId,
      threadId,
      intent,
    );
    // A question about the platform itself crawls its own public site, even on AUTO.
    const selfSiteUrl =
      (await this.selfInspectIntent(intent)) === null
        ? undefined
        : trimTrailingSlashes(AppConfig.get().PUBLIC_SITE_URL.trim());
    const run = await this.researchOrchestrator.run({
      ...(selfSiteUrl !== undefined ? { selfSiteUrl } : {}),
      userId,
      userToken,
      threadId,
      intent,
      providerId: options.providerId,
      forcedProvider: options.forcedProvider,
      forcedModel: options.forcedModel,
      ...(attachmentDigest.length > 0 ? { attachmentDigest } : {}),
      ...(conversation.length > 0 ? { conversation, knownAddresses } : {}),
    });
    if (run !== null) {
      const bundle = this.extractResearchBundle(run);
      this.chatStreamService.emitResearchCompleted(
        threadId,
        bundle.itemCount,
        bundle.toolsUsed,
        bundle.fetchStrategies,
      );
    }
    return run;
  }

  /**
   * The intent that reads the platform's own site, or null. The phrase match only finds a candidate; a model confirms
   * it, so "translate: what can ClawAI do?" reads nothing (rule 67).
   */
  private async selfInspectIntent(intent: string): Promise<string | null> {
    const candidate = buildSelfInspectIntent(intent, AppConfig.get().PUBLIC_SITE_URL);
    return candidate !== null && (await this.researchOrchestrator.confirmsPlatformQuestion(intent))
      ? candidate
      : null;
  }

  /**
   * A search provider was picked but the mode says "no research". Picking a
   * provider is an instruction to use it, so the web is collected first rather
   * than leaving a model that then answers "I cannot search the internet".
   */
  private modeForPickedProvider(providerId: string | undefined): ResearchMode | null {
    return providerId !== undefined && providerId.trim().length > 0
      ? ResearchMode.SEARCH_FETCH
      : null;
  }

  /**
   * Shared research runner used by every chat flow (main + compare +
   * consensus + escalation + …). Callers pass the intent + an optional
   * mode; a falsy mode or empty token short-circuits to null.
   */
  async runResearchForIntent(
    userId: string,
    userToken: string,
    threadId: string,
    intent: string,
    options: ResearchIntentOptions,
  ): Promise<ResearchRunResponse | null> {
    if (options.mode === undefined || options.mode === ResearchMode.NONE) {
      return this.runCommandedResearch(userId, userToken, threadId, intent, options);
    }
    return options.mode === ResearchMode.AUTO
      ? this.runAutoResearch(userId, userToken, threadId, intent, options)
      : this.runExplicitResearch(
          userId,
          userToken,
          threadId,
          intent,
          options,
          options.mode as ResearchMode,
        );
  }

  // Research is off, but the user COMMANDED a page to be read ("crawl <url>",
  // "curl <url>"). Do what was asked, unless the plan has no research unlock.
  private async runCommandedResearch(
    userId: string,
    userToken: string,
    threadId: string,
    intent: string,
    options: ResearchIntentOptions,
  ): Promise<ResearchRunResponse | null> {
    const commanded =
      resolveExplicitFetchMode(intent) ?? this.modeForPickedProvider(options.providerId);
    if (commanded === null && !asksAboutThisPlatform(intent)) return null;
    if (!(await this.accessControlService.hasResearchAccess(userId))) return null;
    // A question about the app itself ("what is the current webapp?") crawls the
    // platform's OWN public site, so the answer comes from its pages (ADR-136).
    const selfInspect = commanded === null ? await this.selfInspectIntent(intent) : null;
    if (commanded === null && selfInspect === null) return null;
    return this.runResearchForIntent(userId, userToken, threadId, selfInspect ?? intent, {
      ...options,
      mode: commanded ?? ResearchMode.SEARCH_FETCH,
    });
  }

  private async runExplicitResearch(
    userId: string,
    userToken: string,
    threadId: string,
    intent: string,
    options: ResearchIntentOptions,
    resolvedMode: ResearchMode,
  ): Promise<ResearchRunResponse | null> {
    if (userToken.length === 0) {
      this.logger.warn(`research: researchMode=${options.mode} but no bearer token; skipping`);
      return null;
    }
    // Announced only once research is actually going to run, so every start
    // the user sees is followed by a completion.
    this.chatStreamService.emitResearchStarted(threadId, resolvedMode);
    const workflow = classifyResearchWorkflow(resolvedMode, intent);
    const searchQuery = await this.standaloneSearchQuery(userId, threadId, intent, workflow);
    const run = await gatewayRun({
      userToken,
      userId,
      intent,
      workflow,
      userMediaUrls: userTypedMediaUrls(intent),
      userLinkUrls: userTypedLinkUrls(intent),
      ...(searchQuery === undefined ? {} : { searchQuery }),
      searchProviderId: options.providerId,
      requestedProvider: options.forcedProvider,
      requestedModel: options.forcedModel,
      correlationId: threadId,
      threadId,
    });
    if (run === null) {
      this.logger.warn(`research: run failed for user ${userId} — continuing without evidence`);
      return run;
    }
    this.logger.log(`research: run ${run.id} completed (${resolvedMode})`);
    const bundle = this.extractResearchBundle(run);
    await this.researchOrchestrator.narratePagesRead(threadId, run);
    this.chatStreamService.emitResearchCompleted(
      threadId,
      bundle.itemCount,
      bundle.toolsUsed,
      bundle.fetchStrategies,
    );
    return run;
  }

  /**
   * In an explicit research mode too, a follow-up ("search again with the lyrics above") must search what it means.
   * Only when there is a conversation and the run searches; a crawl reads the URLs the message names.
   */
  private async standaloneSearchQuery(
    userId: string,
    threadId: string,
    intent: string,
    workflow: ResearchWorkflow,
  ): Promise<string | undefined> {
    if (workflow === ResearchWorkflow.SITE_CRAWL || detectPromptUrls(intent).length > 0) {
      return undefined;
    }
    const { conversation } = await this.researchConversation(userId, threadId, intent);
    return conversation.length === 0
      ? undefined
      : this.researchOrchestrator.standaloneQuery(intent, conversation);
  }

  /** Metadata payload attached to a USER message when research has run. */
  buildResearchMetadata(
    run: ResearchRunResponse | null,
    fileIds: string[] | undefined,
  ): UserMessageMetadata | undefined {
    const metadata: UserMessageMetadata = {};
    if (fileIds !== undefined && fileIds.length > 0) {
      metadata.fileIds = fileIds;
    }
    if (run !== null) {
      metadata.research = { runId: run.id, mode: run.workflow, bundle: run.bundle };
    }
    return Object.keys(metadata).length === 0 ? undefined : metadata;
  }

  async createParallelMessage(
    userId: string,
    dto: ParallelMessageDto,
    userToken: string,
  ): Promise<ParallelResponse> {
    const entitlements = await this.assertCompareAccess(userId, dto);
    // As every other lab: AUTO on a plan without research runs without it.
    const researchMode = await this.gateOrchestrationResearch(userId, dto.researchMode);
    const localOnly = await this.checkLabPicks(userId, dto.threadId, compareChoices(dto));
    await this.assertLabEntry(userId, entitlements, dto, compareLabTargets(dto), false);
    const thread = await this.resolveCompareThread(userId, dto);
    const judgeConfig: ParallelJudgeConfig = {
      enabled: dto.judgeEnabled === true,
      model: dto.judgeModel ?? null,
    };
    const criticConfig: ParallelCriticConfig = {
      enabled: dto.criticEnabled === true,
      model: dto.criticModel ?? null,
    };
    return runAsLabRunKeepingStandInPrices(() =>
      runInLocalOnlyScope(localOnly, () =>
        this.parallelExecutionManager.executeParallel(
          userId,
          thread.id,
          dto.content,
          dto.models,
          judgeConfig,
          criticConfig,
          dto.fileIds,
          {
            mode: researchMode,
            query: dto.researchQuery,
            // `dto.researchProviderId` was never read here — the first of two
            // independent places the user's provider choice was dropped on the
            // compare path.
            providerId: dto.researchProviderId,
            userToken,
          },
          dto.pluginRefs,
        ),
      ),
    );
  }

  // Plan-feature + RBAC gates for compare mode. Extracted so
  // createParallelMessage stays under the 30-line service limit and the gates
  // can be unit-tested in isolation. Research is gated by BOTH the plan-level
  // allowResearchMode flag AND the RESEARCH_USE permission (USER_DEFAULT
  // grants RESEARCH_USE so the default unblocks the dropdown once the plan
  // unlocks it). Compare itself is gated by BOTH the plan-level
  // allowCompareMode flag AND the COMPARE_USE permission (parallel here with
  // research). Judge runs additionally require JUDGE_USE. AUTO is not a research
  // request (see gateOrchestrationResearch), so only a named mode is gated here.
  private async assertCompareAccess(
    userId: string,
    dto: ParallelMessageDto,
  ): Promise<UserEntitlements> {
    const features: PlanFeature[] = ['allowCompareMode'];
    if (dto.judgeEnabled === true) {
      features.push('allowJudgeMode');
    }
    // Critic is a first-class sibling of Judge — gate it on its own plan
    // feature so admins can let Pro keep Judge but withhold Critic if desired.
    // The DTO refine guarantees criticEnabled implies judgeEnabled, so the
    // judge gate is already in the array above when this fires.
    if (dto.criticEnabled === true) {
      features.push('allowCriticReview');
    }
    const asksForResearch =
      dto.researchMode !== undefined &&
      dto.researchMode !== ResearchMode.NONE &&
      dto.researchMode !== ResearchMode.AUTO;
    if (asksForResearch) {
      features.push('allowResearchMode');
    }
    const entitlements = await this.accessControlService.assertCanSendMessage(userId, {
      requireFeature: features,
    });
    // Backend-enforced RBAC permission gates. Frontend route guards already
    // hide the entry points; this is defense-in-depth so a direct API call
    // (curl, scripts, a custom client) cannot bypass the matrix.
    await this.accessControlService.assertCanSendMessage(userId, {
      requirePermission: Permission.COMPARE_USE,
    });
    if (dto.judgeEnabled === true) {
      await this.accessControlService.assertCanSendMessage(userId, {
        requirePermission: Permission.JUDGE_USE,
      });
    }
    if (asksForResearch) {
      await this.accessControlService.assertCanSendMessage(userId, {
        requirePermission: Permission.RESEARCH_USE,
      });
    }
    return entitlements;
  }

  /**
   * Every model the user named for a lab, before anything is stored. A local one must be installed and on the plan
   * (cloud ones pass `assertLabEntry`). On a local-only conversation a pick that would leave this server is
   * refused, and the whole run (judge, critic, planners, helpers, media) gets a scope that allows no cloud model.
   */
  private async checkLabPicks(
    userId: string,
    threadId: string | undefined,
    picks: readonly LabModelTarget[],
  ): Promise<LocalOnlyTurn | undefined> {
    const localOnly = await this.localOnlyLabTurn(userId, threadId, picks);
    for (const pick of picks.filter((entry) => isLocalRuntimeProvider(entry.provider))) {
      await this.accessControlService.assertCanUsePickedLocalModel(userId, pick);
    }
    return localOnly;
  }

  /** The scope of a lab on a local-only conversation. A missing or foreign thread is left to the lab's own check. */
  private async localOnlyLabTurn(
    userId: string,
    threadId: string | undefined,
    choices: readonly LabModelTarget[],
  ): Promise<LocalOnlyTurn | undefined> {
    if (threadId === undefined || threadId.length === 0) {
      return undefined;
    }
    const thread = await this.chatThreadsRepository.findById(threadId);
    if (thread?.userId !== userId || !isLocalOnlyMode(thread.routingMode)) {
      return undefined;
    }
    await this.assertPrivacyFirstCanRun(thread.routingMode);
    if (cloudChoices(choices).length > 0) {
      throw new BusinessException(
        LOCAL_ONLY_LAB_REFUSED_MESSAGE,
        LOCAL_ONLY_BLOCKED_CODE,
        HttpStatus.CONFLICT,
        LOCAL_ONLY_LAB_REFUSED_MESSAGE_KEY,
      );
    }
    return localOnlyTurnOf(RoutingMode.LOCAL_ONLY, thread.routingMode, []);
  }

  // Same refusal as a chat turn there: with no local model at all, no pick could run.
  private async assertPrivacyFirstCanRun(threadMode: RoutingMode): Promise<void> {
    if (threadMode !== RoutingMode.PRIVACY_FIRST) {
      return;
    }
    const { models } = await this.accessControlService.listLocalModels();
    if (models.length === 0) {
      throw privacyFirstRefusal();
    }
  }

  // A lab run passes chat's own gates before anything is stored: the plan's daily chat and message limits, then
  // every connector model it names (plan, cost class, exposure, own published price, token quota). Each model
  // call is admitted again at the chokepoint, which also covers a model this list does not name.
  private async assertLabEntry(
    userId: string,
    entitlements: UserEntitlements | null | undefined,
    request: {
      content?: string | undefined;
      threadId?: string | undefined;
      researchMode?: ResearchMode | undefined;
    },
    targets: readonly LabModelTarget[],
    requireOwnPrice = true,
  ): Promise<void> {
    // A lab opens a pasted link only with research on, so a command alone counts nothing here.
    if (request.researchMode !== undefined && request.researchMode !== ResearchMode.NONE) {
      this.reportPastedLinks(userId, request.content ?? '', request.researchMode);
    }
    await this.assertLabDailyMessageLimit(userId, entitlements);
    if (request.threadId === undefined || request.threadId.length === 0) {
      await this.assertLabDailyChatLimit(userId, entitlements);
    }
    const promptTokens = estimateTokensFromText(request.content ?? '');
    for (const target of targets) {
      await this.accessControlService.assertCanUseLabModel(
        userId,
        target,
        promptTokens,
        requireOwnPrice,
      );
    }
  }

  private async assertLabDailyMessageLimit(
    userId: string,
    entitlements: UserEntitlements | null | undefined,
  ): Promise<void> {
    const limit = entitlements
      ? resolvePlanLimit(entitlements, (limits) => limits.messagesPerDay)
      : null;
    if (
      limit !== null &&
      (await this.chatMessagesRepository.countUserMessagesToday(userId)) >= limit
    ) {
      throw new BusinessException(
        'Daily message limit exceeded',
        'PLAN_DAILY_MESSAGE_LIMIT_EXCEEDED',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
  }

  private async assertLabDailyChatLimit(
    userId: string,
    entitlements: UserEntitlements | null | undefined,
  ): Promise<void> {
    const limit = entitlements
      ? resolvePlanLimit(entitlements, (limits) => limits.chatsPerDay)
      : null;
    if (limit !== null && (await this.chatThreadsRepository.countCreatedToday(userId)) >= limit) {
      throw new BusinessException(
        'Daily chat limit exceeded',
        'PLAN_DAILY_CHAT_LIMIT_EXCEEDED',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
  }

  private async resolveCompareThread(userId: string, dto: ParallelMessageDto): Promise<ChatThread> {
    return resolveOrchestrationThread(this.chatThreadsRepository, userId, {
      threadId: dto.threadId,
      title: orchestrationThreadTitle('Compare', dto.content),
      routingMode: RoutingMode.MANUAL_MODEL,
      contextPackIds: dto.contextPackIds,
    });
  }

  async createConsensusMessage(
    userId: string,
    dto: ConsensusMessageDto,
    userToken: string,
  ): Promise<ConsensusResponse> {
    const entitlements = await this.accessControlService.assertCanSendMessage(userId, {
      requirePermission: Permission.CONSENSUS_MODE_USE,
      requireFeature: 'allowConsensusMode',
    });
    const researchMode = await this.gateOrchestrationResearch(userId, dto.researchMode);
    const localOnly = await this.checkLabPicks(userId, dto.threadId, listedChoices(dto.models));
    await this.assertLabEntry(userId, entitlements, dto, listedLabTargets(dto.models), false);
    const thread = await resolveOrchestrationThread(this.chatThreadsRepository, userId, {
      threadId: dto.threadId,
      title: orchestrationThreadTitle('Consensus', dto.content),
      routingMode: RoutingMode.MANUAL_MODEL,
      contextPackIds: dto.contextPackIds,
    });

    return runAsLabRunKeepingStandInPrices(() =>
      runInLocalOnlyScope(localOnly, () =>
        this.consensusExecutionManager.executeConsensus(
          userId,
          thread.id,
          dto.content,
          dto.models,
          dto.fileIds,
          researchMode,
          dto.researchProviderId,
          userToken,
          dto.pluginRefs,
        ),
      ),
    );
  }

  async createEscalationChainMessage(
    userId: string,
    dto: EscalationChainMessageDto,
    userToken: string,
  ): Promise<EscalationChainResponse> {
    // Gate research at the chain level — the per-step DTO field is forwarded
    // verbatim to each escalation step; the user-facing gate fires once at
    // the entry point regardless of how many steps request research.
    const researchStep = dto.chain.find(
      (step) => step.researchMode !== undefined && step.researchMode !== ResearchMode.NONE,
    );
    const chainResearchMode = researchStep?.researchMode;
    const entitlements = await this.accessControlService.assertCanSendMessage(userId, {
      requirePermission: Permission.ESCALATION_CHAIN_USE,
      requireFeature: 'allowEscalationChain',
    });
    const researchMode = await this.gateOrchestrationResearch(userId, chainResearchMode);
    const localOnly = await this.checkLabPicks(userId, dto.threadId, listedChoices(dto.chain));
    const typed = { ...dto, researchMode: chainResearchMode };
    await this.assertLabEntry(userId, entitlements, typed, listedLabTargets(dto.chain), false);
    const thread = await resolveOrchestrationThread(this.chatThreadsRepository, userId, {
      threadId: dto.threadId,
      title: orchestrationThreadTitle('Escalation', dto.content),
      routingMode: RoutingMode.MANUAL_MODEL,
      contextPackIds: dto.contextPackIds,
    });

    return runAsLabRunKeepingStandInPrices(() =>
      runInLocalOnlyScope(localOnly, () =>
        this.escalationChainManager.executeEscalationChain(
          userId,
          thread.id,
          dto.content,
          dto.chain,
          dto.fileIds,
          researchMode,
          userToken,
          researchStep?.researchProviderId,
          dto.pluginRefs,
        ),
      ),
    );
  }

  async createRepairMessage(
    userId: string,
    dto: RepairMessageDto,
    userToken: string,
  ): Promise<AnswerRepairResponse> {
    const entitlements = await this.accessControlService.assertCanSendMessage(userId, {
      requirePermission: Permission.REPAIR_LAB_USE,
      requireFeature: 'allowRepairLab',
    });
    const request = await this.withGatedResearch(userId, dto);
    const provider = dto.requestedProvider ?? dto.targetProvider;
    const model = dto.requestedModel ?? dto.targetModel;
    const localOnly = await this.checkLabPicks(
      userId,
      dto.threadId,
      singlePickChoices(provider, model),
    );
    await this.assertLabEntry(userId, entitlements, dto, selectedLabTargets(provider, model));
    return runAsLabRun(() =>
      runInLocalOnlyScope(localOnly, () =>
        this.answerRepairManager.executeRepair(userId, request, userToken),
      ),
    );
  }

  async executeDecomposition(
    userId: string,
    dto: DecomposeTaskDto,
    userToken: string,
  ): Promise<TaskDecompositionResponse> {
    const entitlements = await this.accessControlService.assertCanSendMessage(userId, {
      requirePermission: Permission.TASK_DECOMPOSER_USE,
      requireFeature: 'allowTaskDecomposer',
    });
    const request = await this.withGatedResearch(userId, dto);
    const localOnly = await this.checkLabPicks(
      userId,
      dto.threadId,
      singlePickChoices(dto.requestedProvider, dto.requestedModel),
    );
    const targets = selectedLabTargets(dto.requestedProvider, dto.requestedModel);
    await this.assertLabEntry(userId, entitlements, dto, targets);
    return runAsLabRun(() =>
      runInLocalOnlyScope(localOnly, () =>
        this.taskDecompositionManager.executeDecomposition(userId, request, userToken),
      ),
    );
  }

  async executeBestOfN(
    userId: string,
    dto: BestOfNMessageDto,
    userToken: string,
  ): Promise<BestOfNResponse> {
    const entitlements = await this.accessControlService.assertCanSendMessage(userId, {
      requirePermission: Permission.BEST_OF_N_USE,
      requireFeature: 'allowBestOfN',
    });
    const request = await this.withGatedResearch(userId, dto);
    const localOnly = await this.checkLabPicks(userId, dto.threadId, bestOfNChoices(dto));
    await this.assertLabEntry(userId, entitlements, dto, bestOfNLabTargets(dto));
    return runAsLabRun(() =>
      runInLocalOnlyScope(localOnly, () =>
        this.bestOfNManager.executeBestOfN(userId, request, userToken),
      ),
    );
  }

  async executeCostEnsemble(
    userId: string,
    dto: CostEnsembleMessageDto,
    userToken: string,
  ): Promise<CostEnsembleResponse> {
    const entitlements = await this.accessControlService.assertCanSendMessage(userId, {
      requirePermission: Permission.COST_ENSEMBLE_USE,
      requireFeature: 'allowCostEnsemble',
    });
    const request = await this.withGatedResearch(userId, dto);
    const localOnly = await this.checkLabPicks(
      userId,
      dto.threadId,
      singlePickChoices(dto.requestedProvider, dto.requestedModel),
    );
    const targets = selectedLabTargets(dto.requestedProvider, dto.requestedModel);
    await this.assertLabEntry(userId, entitlements, dto, targets);
    return runAsLabRun(() =>
      runInLocalOnlyScope(localOnly, () =>
        this.costEnsembleManager.executeCostEnsemble(userId, request, userToken),
      ),
    );
  }

  async executeVerify(
    userId: string,
    dto: VerifyMessageDto,
    userToken: string,
  ): Promise<VerifyResponse> {
    // Verifier is a separate orchestration lab with its own permission +
    // plan-tier gate. It is intentionally NOT the same gate as the
    // per-lane Judge / Critic toggles inside compare mode (those keep
    // their own allowJudgeMode / allowCriticReview / JUDGE_USE checks),
    // which is why this endpoint does not depend on JUDGE_USE.
    const entitlements = await this.accessControlService.assertCanSendMessage(userId, {
      requirePermission: Permission.VERIFIER_USE,
      requireFeature: 'allowVerifier',
    });
    const request = await this.withGatedResearch(userId, dto);
    const localOnly = await this.checkLabPicks(
      userId,
      dto.threadId,
      singlePickChoices(dto.requestedProvider, dto.requestedModel),
    );
    const targets = selectedLabTargets(dto.requestedProvider, dto.requestedModel);
    await this.assertLabEntry(userId, entitlements, dto, targets);
    return runAsLabRun(() =>
      runInLocalOnlyScope(localOnly, () =>
        this.verifierManager.executeVerify(userId, request, userToken),
      ),
    );
  }

  async executePipeline(
    userId: string,
    dto: PipelineMessageDto,
    userToken: string,
  ): Promise<PipelineResponse> {
    const entitlements = await this.accessControlService.assertCanSendMessage(userId, {
      requirePermission: Permission.PIPELINE_LAB_USE,
      requireFeature: 'allowPipelineLab',
    });
    const request = await this.withGatedResearch(userId, dto);
    const localOnly = await this.checkLabPicks(userId, dto.threadId, pipelineChoices(dto));
    await this.assertLabEntry(userId, entitlements, dto, pipelineLabTargets(dto));
    return runAsLabRun(() =>
      runInLocalOnlyScope(localOnly, () =>
        this.pipelineManager.executePipeline(userId, request, userToken),
      ),
    );
  }

  async executeRolePack(
    userId: string,
    dto: RolePackMessageDto,
    userToken: string,
  ): Promise<RolePackResponse> {
    const entitlements = await this.accessControlService.assertCanSendMessage(userId, {
      requirePermission: Permission.ROLE_PACK_USE,
      requireFeature: 'allowRolePack',
    });
    const request = await this.withGatedResearch(userId, dto);
    const localOnly = await this.checkLabPicks(
      userId,
      dto.threadId,
      singlePickChoices(dto.requestedProvider, dto.requestedModel),
    );
    const targets = selectedLabTargets(dto.requestedProvider, dto.requestedModel);
    await this.assertLabEntry(userId, entitlements, dto, targets);
    return runAsLabRun(() =>
      runInLocalOnlyScope(localOnly, () =>
        this.rolePackManager.executeRolePack(userId, request, userToken),
      ),
    );
  }

  /**
   * Finds matches inside one thread.
   *
   * Ownership is checked exactly as it is for reading the thread — the search
   * is a read of the same rows, so it cannot be a weaker gate than the list it
   * jumps into.
   */
  async searchInThread(
    threadId: string,
    userId: string,
    query: SearchMessagesQueryDto,
  ): Promise<InThreadSearchMatch[]> {
    const thread = await this.chatThreadsRepository.findById(threadId);
    if (!thread) {
      throw new EntityNotFoundException('ChatThread', threadId);
    }
    this.validateOwnership(thread, userId);

    const matches = await this.chatMessagesRepository.searchByThreadId(
      threadId,
      query.q,
      query.limit,
    );
    this.logger.debug(`searchInThread: thread=${threadId} matches=${String(matches.length)}`);
    return matches.map((match) => ({
      messageId: match.id,
      role: match.role,
      snippet: buildSearchSnippet(match.content, query.q),
      createdAt: match.createdAt.toISOString(),
    }));
  }

  async getMessages(
    threadId: string,
    userId: string,
    query: ListMessagesQueryDto,
  ): Promise<CursorPaginatedResult<ChatMessage>> {
    this.logger.debug(
      `getMessages: fetching thread ${threadId} before=${query.before ?? '(newest)'} limit=${String(query.limit)}`,
    );
    const thread = await this.chatThreadsRepository.findById(threadId);
    if (!thread) {
      throw new EntityNotFoundException('ChatThread', threadId);
    }
    this.validateOwnership(thread, userId);

    const [messages, total] = await Promise.all([
      this.chatMessagesRepository.findByThreadId(threadId, query.before, query.limit),
      this.chatMessagesRepository.countByThreadId(threadId),
    ]);

    this.logger.debug(
      `getMessages: returned ${String(messages.length)} of ${String(total)} messages for thread ${threadId}`,
    );

    // A full page might still be the last one — the only way to know for
    // certain is that the NEXT fetch with this cursor returns nothing. A
    // short page (or none) is certain: there is nothing older left.
    const oldest = messages.at(-1);
    const nextBefore = messages.length === query.limit && oldest ? oldest.id : null;

    return {
      data: messages,
      meta: { total, limit: query.limit, nextBefore },
    };
  }

  async getMessage(id: string, userId: string): Promise<ChatMessage> {
    const message = await this.chatMessagesRepository.findById(id);
    if (!message) {
      throw new EntityNotFoundException('ChatMessage', id);
    }

    const thread = await this.chatThreadsRepository.findById(message.threadId);
    if (!thread) {
      throw new EntityNotFoundException('ChatThread', message.threadId);
    }
    this.validateOwnership(thread, userId);

    return message;
  }

  async setFeedback(
    userId: string,
    messageId: string,
    feedback: string | null,
  ): Promise<ChatMessage> {
    this.logger.log(
      `setFeedback: setting feedback="${feedback ?? 'null'}" on message ${messageId}`,
    );
    const message = await this.chatMessagesRepository.findById(messageId);
    if (!message) {
      throw new EntityNotFoundException('ChatMessage', messageId);
    }
    const thread = await this.chatThreadsRepository.findById(message.threadId);
    if (!thread) {
      throw new EntityNotFoundException('ChatThread', message.threadId);
    }
    this.validateOwnership(thread, userId);
    const updated = await this.chatMessagesRepository.updateFeedback(messageId, feedback);
    void this.rabbitMQService.publish(
      EventPattern.MESSAGE_FEEDBACK_SET,
      this.buildFeedbackEvent(updated, feedback),
    );
    this.logger.log(`setFeedback: completed for message ${messageId}`);
    return updated;
  }

  private buildFeedbackEvent(
    updated: ChatMessage,
    feedback: string | null,
  ): Record<string, unknown> {
    const metadata = this.readMetadata(updated.metadata);
    const routeRoadmap = this.readNestedObject(metadata, 'routeRoadmap');
    return {
      messageId: updated.id,
      threadId: updated.threadId,
      feedback,
      routingMessageId: this.readMetaString(metadata, 'sourceMessageId'),
      provider: updated.provider ?? undefined,
      model: updated.model ?? undefined,
      routingMode: updated.routingMode ?? undefined,
      routerModel: updated.routerModel ?? null,
      judgeDecision: this.readMetaString(metadata, 'judgeDecision'),
      judgeConfidence: this.readMetaNumber(metadata, 'judgeConfidence'),
      detectedCategory: this.readMetaString(routeRoadmap, 'selectedExecutionPath'),
      timestamp: new Date().toISOString(),
    };
  }

  private readNestedObject(
    source: Record<string, unknown> | null,
    key: string,
  ): Record<string, unknown> | null {
    const value = recordGet(source, key);
    return value !== null && typeof value === 'object' ? (value as Record<string, unknown>) : null;
  }

  private readMetaString(source: Record<string, unknown> | null, key: string): string | undefined {
    const value = recordGet(source, key);
    return typeof value === 'string' ? value : undefined;
  }

  private readMetaNumber(source: Record<string, unknown> | null, key: string): number | undefined {
    const value = recordGet(source, key);
    return typeof value === 'number' ? value : undefined;
  }

  private readMetadata(value: unknown): Record<string, unknown> | null {
    return value !== null && typeof value === 'object' ? (value as Record<string, unknown>) : null;
  }

  /**
   * Pages `runOllamaCloudRetrievalTurn` can offer as `get_crawled_page`,
   * read from the SAME `metadata.research.bundle` this method's neighbour
   * (`synthesizeTranscriptFromBundle`) already reads for the transcript —
   * no second fetch to research-service, no new field threaded across the
   * `message.routed` event. `undefined` for every workflow except
   * SITE_CRAWL: a search-only or search+fetch run's items are already
   * fully in context, so there is nothing further worth letting the model
   * ask for. See ADR-093.
   */
  private extractCrawlRetrieval(
    latestUserMetadata: Record<string, unknown> | null,
  ): CrawlRetrievalContext | undefined {
    if (!latestUserMetadata) {
      return undefined;
    }
    const researchRecord = this.readNestedObject(latestUserMetadata, 'research');
    if (researchRecord === null || this.readMetaString(researchRecord, 'mode') !== 'SITE_CRAWL') {
      return undefined;
    }
    const bundleRecord = this.readNestedObject(researchRecord, 'bundle');
    const items = bundleRecord === null ? undefined : recordGet(bundleRecord, 'items');
    if (!Array.isArray(items)) {
      return undefined;
    }
    const pages: CrawlRetrievalPage[] = items
      .filter((item): item is Record<string, unknown> => item !== null && typeof item === 'object')
      .map((item) => ({
        url: this.readMetaString(item, 'url') ?? '',
        title: this.readMetaString(item, 'title') ?? null,
        content: this.readMetaString(item, 'snippet') ?? '',
      }))
      .filter((page) => page.url.length > 0);
    return pages.length > 0 ? { pages } : undefined;
  }

  async regenerateMessage(
    id: string,
    userId: string,
    dto: RegenerateMessageDto = {},
  ): Promise<ChatMessage> {
    this.logger.log(`regenerateMessage: starting for message ${id} by user ${userId}`);
    const message = await this.chatMessagesRepository.findById(id);
    if (!message) {
      throw new EntityNotFoundException('ChatMessage', id);
    }

    const thread = await this.chatThreadsRepository.findById(message.threadId);
    if (!thread) {
      throw new EntityNotFoundException('ChatThread', message.threadId);
    }
    this.validateOwnership(thread, userId);
    await this.assertThreadReviewAccess(userId, thread);

    // The button lives on the ASSISTANT bubble, so `id` is an assistant row.
    // Routing must be told about the USER turn it answered: the consumer looks
    // the routed id up with `role === 'USER'` and throws when it cannot find
    // it, which used to strand the run with no answer and no error.
    const target = await this.resolveRegenerationTarget(message);

    const routing = resolveRegenerateRouting(dto, thread, target.routingMode ?? RoutingMode.AUTO);
    const regenProvider = routing.forcedProvider;
    const regenModel = routing.forcedModel;
    const regenRoutingMode = routing.routingMode;
    // A regeneration is a new provider call: the same plan gate as a new
    // message — a model the plan forbids, a spent quota — and the same access
    // list on the event, or routing treats the turn as restricted-to-nothing.
    const entitlements = await this.accessControlService.assertCanSendMessage(userId, {
      provider: regenProvider,
      model: regenModel,
      promptTokens: estimateTokensFromText(target.content),
    });

    this.logger.log(
      `regenerateMessage: publishing message.created for ${target.id} (requested via ${id}) mode=${regenRoutingMode}`,
    );
    // Stored BEFORE the event goes out: the re-run reads the mode from the row.
    await this.applyContextSaveMode(target, dto.contextSaveMode);
    const rerunFields = await this.rerunEventFields(userId, target);
    void this.rabbitMQService.publish(EventPattern.MESSAGE_CREATED, {
      messageId: target.id,
      threadId: target.threadId,
      userId,
      // The user's question, never the model's previous answer: routing scores
      // this text, so sending the answer made every regeneration route on the
      // wrong input.
      content: resolveRoutingContent(target.content, target.metadata),
      routingMode: regenRoutingMode,
      forcedProvider: regenProvider,
      forcedModel: regenModel,
      allowedModels: entitlements ? allowedModelKeys(entitlements) : [],
      modelAccessMode: entitlements?.modelAccessMode,
      allowedCostClasses: entitlements?.allowedCostClasses ?? [],
      regenerate: true,
      ...rerunFields,
      timestamp: new Date().toISOString(),
    });

    return message;
  }

  /**
   * What a re-run event adds beyond the plan fields. It also saves which app
   * asked, before the event goes out: the answer has no token to read it from.
   */
  private async rerunEventFields(
    userId: string,
    turn: ChatMessage,
  ): Promise<AttachmentModalityFields & { previousTurnKind?: PreviousTurnKind }> {
    await this.turnClients?.remember(turn.id);
    const modality = await this.resolveRerunAttachmentModality(userId, turn);
    return { ...modality, ...(await this.previousTurnKindField(turn)) };
  }

  // The user row an answer recorded as `metadata.sourceMessageId`, when it still exists.
  private async findAnsweredUserMessage(message: ChatMessage): Promise<ChatMessage | null> {
    const metadata = message.metadata as Record<string, unknown> | null;
    const sourceId = metadata?.['sourceMessageId'];
    if (typeof sourceId !== 'string' || sourceId.length === 0) {
      return null;
    }
    const source = await this.chatMessagesRepository.findById(sourceId);
    return source?.role === MessageRole.USER ? source : null;
  }

  /**
   * Finds the user turn a regeneration should re-run.
   *
   * A user row regenerates itself. An assistant row resolves to the question it
   * answered — `metadata.sourceMessageId` when the answer recorded one, and
   * otherwise the nearest preceding user row in the thread.
   *
   * Refuses loudly when neither resolves. The alternative is what shipped:
   * publishing an id the consumer cannot match, which failed silently with the
   * spinner running until the client gave up three minutes later.
   */
  private async resolveRegenerationTarget(message: ChatMessage): Promise<ChatMessage> {
    if (message.role === MessageRole.USER) {
      return message;
    }

    const answered = await this.findAnsweredUserMessage(message);
    if (answered) {
      return answered;
    }

    const recent = await this.chatMessagesRepository.findRecentByThreadId(message.threadId, 50);
    const preceding = findPrecedingUserMessage(recent, message.id);
    if (preceding) {
      return preceding;
    }

    throw new BusinessException(
      'There is no question to regenerate an answer for',
      REGENERATION_TARGET_MISSING_CODE,
      HttpStatus.CONFLICT,
      REGENERATION_TARGET_MISSING_MESSAGE_KEY,
    );
  }

  /**
   * Rewrites a user prompt and runs the thread again from that point.
   *
   * Everything below the edited message is deleted. Those were answers to a
   * question that no longer exists, and an answer attached to a question nobody
   * asked is worse than no answer — it is the conversation quietly lying about
   * what happened. This is destructive and deliberate; the frontend confirms
   * before calling it.
   *
   * Only a user message qualifies. Editing an assistant turn would let the
   * transcript claim a model said something it did not, which is the one thing
   * a chat log has to be trusted about.
   */
  async editAndRerunMessage(
    id: string,
    userId: string,
    content: string,
    contextSaveMode?: ContextSaveMode,
  ): Promise<ChatMessage> {
    const message = await this.chatMessagesRepository.findById(id);
    if (!message) {
      throw new EntityNotFoundException('ChatMessage', id);
    }
    if (message.role !== MessageRole.USER) {
      throw new BusinessException(
        'Only your own message can be edited',
        MESSAGE_NOT_EDITABLE_CODE,
        HttpStatus.CONFLICT,
        MESSAGE_NOT_EDITABLE_MESSAGE_KEY,
      );
    }

    const thread = await this.chatThreadsRepository.findById(message.threadId);
    if (!thread) {
      throw new EntityNotFoundException('ChatThread', message.threadId);
    }
    this.validateOwnership(thread, userId);

    const trimmed = content.trim();
    if (trimmed === message.content.trim()) {
      throw new BusinessException(
        'The message is unchanged',
        MESSAGE_EDIT_UNCHANGED_CODE,
        HttpStatus.BAD_REQUEST,
        MESSAGE_EDIT_UNCHANGED_MESSAGE_KEY,
      );
    }

    await this.applyEditAndRerun(message, thread, userId, trimmed, contextSaveMode);
    return { ...message, content: trimmed, editedAt: new Date() };
  }

  /**
   * Merges the save mode chosen for a re-run into the user turn's metadata, so
   * the orchestrator (which reads it from the row) honours it on regenerate and
   * edit as it does on a new message. No mode keeps the stored one.
   */
  private async applyContextSaveMode(
    message: ChatMessage,
    contextSaveMode: ContextSaveMode | undefined,
  ): Promise<ChatMessage> {
    if (contextSaveMode === undefined) return message;
    const current = message.metadata;
    const base =
      typeof current === 'object' && current !== null && !Array.isArray(current)
        ? (current as Record<string, unknown>)
        : {};
    const metadata = { ...base, contextSaveMode };
    await this.chatMessagesRepository.updateMetadata(message.id, metadata as Prisma.InputJsonValue);
    return { ...message, metadata: metadata as Prisma.JsonValue };
  }

  /** The write half of an edit: replace, prune below, run again. */
  private async applyEditAndRerun(
    message: ChatMessage,
    thread: ChatThread,
    userId: string,
    content: string,
    contextSaveMode?: ContextSaveMode,
  ): Promise<void> {
    const forcedProvider = thread.preferredProvider ?? undefined;
    const forcedModel = thread.preferredModel ?? undefined;
    // The plan gate runs BEFORE anything is rewritten or deleted (ADR-132):
    // a user refused for quota or model must not lose the rest of the thread
    // to an edit that then cannot run.
    const entitlements = await this.accessControlService.assertCanSendMessage(userId, {
      provider: forcedProvider,
      model: forcedModel,
      promptTokens: estimateTokensFromText(content),
    });
    // Written only when still null, so a second edit keeps the first version.
    await this.chatMessagesRepository.replaceContent(
      message.id,
      content,
      message.originalContent === null ? message.content : null,
    );
    const removed = await this.chatMessagesRepository.deleteCreatedAfter(
      message.threadId,
      message.createdAt,
    );
    this.logger.log(
      `editAndRerunMessage: message=${message.id} thread=${message.threadId} removedBelow=${removed}`,
    );

    // Stored BEFORE the event goes out: the re-run reads the mode from the row.
    const rerun = await this.applyContextSaveMode(message, contextSaveMode);
    // What the old text linked to goes with it.
    const stripped = withoutMediaLinks(rerun.metadata);
    if (stripped !== null) {
      await this.chatMessagesRepository.updateMetadata(
        message.id,
        stripped as Prisma.InputJsonValue,
      );
    }
    const turn = stripped === null ? rerun : { ...rerun, metadata: stripped as Prisma.JsonValue };
    const publish = async (current: ChatMessage): Promise<void> =>
      this.publishRerun(current, userId, content, forcedProvider, forcedModel, entitlements);
    if (!(await this.hasLinkWork(turn.threadId, content))) {
      await publish(turn);
      return;
    }
    // Reading the new links runs after the request returns, as on a new message.
    const ownLinks = storedMediaLinksOf(rerun.metadata);
    void runInLocalOnlyScope(localOnlyTurnOf(message.routingMode, thread.routingMode, []), () =>
      this.readEditedLinksThenPublish(userId, turn, content, ownLinks, publish),
    );
  }

  private async readEditedLinksThenPublish(
    userId: string,
    turn: ChatMessage,
    content: string,
    ownLinks: readonly StoredMediaLink[],
    publish: (current: ChatMessage) => Promise<void>,
  ): Promise<void> {
    let current = turn;
    try {
      await this.narration.reset(turn.threadId);
      const metadata = (turn.metadata ?? undefined) as object | undefined;
      await this.readTurnLinks(userId, turn, content, metadata, null, ownLinks);
      current = (await this.chatMessagesRepository.findById(turn.id)) ?? turn;
    } catch (error: unknown) {
      this.logger.warn(
        `editAndRerunMessage: links not read for ${turn.id} - ${error instanceof Error ? error.message : 'error'}`,
      );
    }
    // Edited again while its links were read: the later edit publishes.
    if (await this.wasSuperseded(turn.id, content)) {
      return;
    }
    await publish(current).catch((error: unknown) => {
      this.logger.error(
        `editAndRerunMessage: re-run of ${turn.id} not published - ${error instanceof Error ? error.message : 'error'}`,
      );
    });
  }

  private async publishRerun(
    message: ChatMessage,
    userId: string,
    content: string,
    forcedProvider: string | undefined,
    forcedModel: string | undefined,
    entitlements: UserEntitlements | null,
  ): Promise<void> {
    const rerunFields = await this.rerunEventFields(userId, message);
    void this.rabbitMQService.publish(EventPattern.MESSAGE_CREATED, {
      messageId: message.id,
      threadId: message.threadId,
      userId,
      content: resolveRoutingContent(content, message.metadata),
      routingMode: forcedProvider && forcedModel ? RoutingMode.MANUAL_MODEL : message.routingMode,
      forcedProvider,
      forcedModel,
      allowedModels: entitlements ? allowedModelKeys(entitlements) : [],
      modelAccessMode: entitlements?.modelAccessMode,
      allowedCostClasses: entitlements?.allowedCostClasses ?? [],
      // The same flag regeneration uses: routing must not bill this as a new
      // turn against the daily message ceiling, because it is the same turn.
      regenerate: true,
      ...rerunFields,
      timestamp: new Date().toISOString(),
    });
  }

  async handleMessageRouted(payload: MessageRoutedData): Promise<void> {
    this.logger.log(
      `handleMessageRouted: starting for message ${payload.messageId} via ${payload.selectedProvider}/${payload.selectedModel}`,
    );
    const startedAt = Date.now();
    this.chatStreamService.emitRequestAccepted(payload.threadId);
    // Back to the model the user chose (or the router picked), which now writes
    // the answer from whatever the research steps gathered.
    await this.narration.append(payload.threadId, {
      kind: NarrationKind.AI_THINKING,
      params: { model: payload.selectedModel ?? '' },
    });

    // The guarded region starts HERE, not at the model call.
    //
    // Everything below — the message-window lookup, thread settings, context
    // assembly — used to sit outside the try. A throw in any of it skipped
    // `handleMessageRoutedFailure`, which is the only code that writes an error
    // row and emits a terminal stream event, and `onMessageRouted` then caught
    // it and returned normally so the broker ACKed the message. The result was
    // a run with no answer, no error and no terminal frame: the client kept its
    // spinner until it gave up three minutes later, and the answer never came.
    //
    // `thread` and `routedMessages` are declared out here so the failure
    // handler still has whatever was resolved before the throw.
    const progress: MessageRoutedProgress = { thread: null, routedMessages: [] };
    try {
      await this.answerRoutedMessage(payload, startedAt, progress);
    } catch (error: unknown) {
      await this.handleMessageRoutedFailure(
        error,
        payload,
        progress.thread,
        progress.routedMessages,
        startedAt,
      );
      throw error;
    }
  }

  // The guarded body of `handleMessageRouted`. Records what it resolves on
  // `progress` so the caller's failure handler sees it after a throw.
  private async answerRoutedMessage(
    payload: MessageRoutedData,
    startedAt: number,
    progress: MessageRoutedProgress,
  ): Promise<void> {
    await this.loadRoutedWindow(payload, progress);
    // Before any helper, follow-up override or model call: a refused privacy-first turn reaches nothing.
    assertNotPrivacyRefused(payload.routingRefusalCode);
    // Everything from here (save judge, context, answer, judge, critic, follow-ups) is one turn.
    await runInLocalOnlyScope(
      localOnlyTurnOf(
        payload.routingMode,
        progress.thread?.routingMode,
        routedAnswerTargets(payload),
      ),
      () => this.answerLoadedMessage(payload, startedAt, progress),
    );
  }

  private async answerLoadedMessage(
    payload: MessageRoutedData,
    startedAt: number,
    progress: MessageRoutedProgress,
  ): Promise<void> {
    const { thread, routedMessages } = progress;
    // "Remember this / add this to my context" (ADR-134): a planner model
    // decides and the saves run before the answer, so the answering model
    // can confirm them. The keyword path, confirmed without a model call,
    // runs only when no planner answers (owner feature 11, rules/57).
    const contextSave =
      thread === null
        ? null
        : await this.resolveContextSave(thread.userId, payload.threadId, routedMessages);
    if (contextSave?.kind === 'LEGACY' && thread !== null) {
      await this.completeSaveTurn(payload, contextSave.outcome, thread, routedMessages, startedAt);
      return;
    }
    const threadSettings = await this.withModelContextWindow(
      this.extractThreadSettings(thread),
      payload.selectedProvider,
      payload.selectedModel,
    );
    const fileIds = this.extractFileIdsFromMessages(routedMessages);
    const latestUserMetadata = this.extractLatestUserMetadata(routedMessages);
    const effectivePayload = await this.applyFollowUpOverrides(payload, thread, routedMessages);
    const namedContext = await this.withNoWebNote(
      await this.assembleRoutedContext(
        payload,
        thread,
        routedMessages,
        threadSettings,
        fileIds,
        latestUserMetadata,
      ),
      thread,
      latestUserMetadata,
    );
    await this.runLlmAndStore(
      effectivePayload,
      payload,
      contextSave?.kind === 'AI'
        ? withContextSaveNote(namedContext, contextSave.modelNote)
        : namedContext,
      threadSettings,
      fileIds,
      thread,
      routedMessages,
      latestUserMetadata,
      contextSave?.kind === 'AI' ? contextSave.record : undefined,
    );
  }

  private async loadRoutedWindow(
    payload: MessageRoutedData,
    progress: MessageRoutedProgress,
  ): Promise<void> {
    const [threadMessages, loadedThread] = await Promise.all([
      this.chatMessagesRepository.findRecentByThreadId(
        payload.threadId,
        THREAD_HISTORY_FETCH_LIMIT,
      ),
      this.chatThreadsRepository.findById(payload.threadId),
    ]);
    progress.thread = loadedThread;
    const chronologicalMessages = [...threadMessages].reverse();
    progress.routedMessages = this.resolveRoutedMessageWindow(
      chronologicalMessages,
      payload.messageId,
    );
  }

  private async assembleRoutedContext(
    payload: MessageRoutedData,
    thread: ChatThread | null,
    routedMessages: ChatMessage[],
    threadSettings: ThreadSettings | undefined,
    fileIds: string[] | undefined,
    latestUserMetadata: Record<string, unknown> | null,
  ): Promise<AssembledContext> {
    const context = await this.contextAssemblyManager.assemble(
      thread?.userId ?? 'system',
      routedMessages,
      threadSettings,
      thread?.contextPackIds ?? undefined,
      fileIds,
      undefined,
      payload.routingMode as RoutingMode,
    );
    // A model named in the prompt reads the task without "use X to"; one that
    // could not be used is announced by the answer, never swapped silently.
    return withPluginRefs(
      withNamedModelNotice(
        withNamedModelPrompt(withTurnIntent(context, payload.turnIntent), payload.namedModelPrompt),
        payload.namedModelNotice,
      ),
      pluginRefsFor(undefined, latestUserMetadata),
      { threadId: payload.threadId, messageId: payload.messageId },
    );
  }

  /**
   * Stores the confirmation of a "save this" turn as the assistant reply and
   * closes the stream exactly like a model answer. Zero tokens: no model ran,
   * so nothing is deducted. The published completion carries no user text,
   * so memory extraction does not re-mine the pasted document.
   */
  /** The AI save path when wired, else the keyword path; null = not a save turn. */
  private async resolveContextSave(
    userId: string,
    threadId: string,
    messages: ChatMessage[],
  ): Promise<ContextSaveDecision | null> {
    if (this.contextSaveOrchestrator !== undefined) {
      return this.contextSaveOrchestrator.handle(userId, threadId, messages);
    }
    const outcome = await this.saveToContext?.trySave(userId, threadId, messages);
    return outcome === undefined || outcome === null ? null : { kind: 'LEGACY', outcome };
  }

  private async completeSaveTurn(
    payload: MessageRoutedData,
    outcome: SaveToContextOutcome,
    thread: ChatThread,
    routedMessages: ChatMessage[],
    startedAt: number,
  ): Promise<void> {
    const command = [...routedMessages].reverse().find((message) => message.role === 'USER');
    const llmResponse: LlmResponse = {
      content: renderSaveConfirmation(outcome, detectConfirmationLocale(command?.content ?? '')),
      provider: SAVE_TO_CONTEXT_PROVIDER,
      model: SAVE_TO_CONTEXT_MODEL,
      inputTokens: 0,
      outputTokens: 0,
      latencyMs: Math.max(1, Date.now() - startedAt),
      usedFallback: false,
    };
    const assistantMessage = await this.storeAssistantResponse(payload, llmResponse, {
      memoryCount: 0,
      fileIds: [],
    });
    await this.updateThreadAfterResponse(payload.threadId, llmResponse);
    this.chatStreamService.emitCompletion(
      payload.threadId,
      llmResponse.provider,
      llmResponse.model,
    );
    this.logger.log(
      `completeSaveTurn: thread=${payload.threadId} outcome=${outcome.kind} message=${assistantMessage.id}`,
    );
    this.publishMessageCompleted(payload, assistantMessage, llmResponse, thread, []);
  }

  private async handleMessageRoutedFailure(
    error: unknown,
    payload: MessageRoutedData,
    thread: ChatThread | null,
    chronologicalMessages: ChatMessage[],
    startedAt: number,
  ): Promise<void> {
    // Stored as the assistant's reply and pushed over SSE, so it is the last
    // place a provider's own text could reach a user. Anything carrying a URL
    // (a billing or key-management link) is replaced whole, whichever path
    // produced it; the log line keeps the redacted original.
    const rawMsg = error instanceof Error ? error.message : 'All providers failed';
    const errorMsg = sanitizeUserFacingErrorMessage(rawMsg, PROVIDER_REQUEST_FAILED_MESSAGE);
    const errorCode = error instanceof BusinessException ? error.code : undefined;
    const errorMessageKey = error instanceof BusinessException ? error.messageKey : undefined;
    const failureLatencyMs = Math.max(1, Date.now() - startedAt);
    this.logger.error(
      `handleMessageRouted: failed for message ${payload.messageId} - ${redactProviderText(rawMsg)}`,
    );
    const suggestedModels =
      error instanceof PickedModelFailedException ? [...error.suggestedModels] : undefined;
    const errorMessage = await this.storeErrorResponse(
      payload,
      errorMsg,
      errorCode,
      errorMessageKey,
      suggestedModels,
    );
    this.chatStreamService.emitError(payload.threadId, errorMsg, {
      ...(errorCode === undefined ? {} : { code: errorCode }),
      ...(errorMessageKey === undefined ? {} : { messageKey: errorMessageKey }),
      ...(suggestedModels === undefined ? {} : { suggestedModels }),
    });
    this.publishMessageCompleted(
      payload,
      errorMessage,
      {
        content: errorMessage.content,
        provider: errorMessage.provider ?? payload.selectedProvider,
        model: errorMessage.model ?? payload.selectedModel,
        latencyMs: failureLatencyMs,
        usedFallback: true,
      },
      thread,
      chronologicalMessages,
      { executionSuccess: false, finalStatus: 'failed', errorMessage: errorMsg },
    );
  }

  private async applyFollowUpOverrides(
    payload: MessageRoutedData,
    thread: ChatThread | null,
    chronologicalMessages: ChatMessage[],
  ): Promise<MessageRoutedData> {
    // Routing already swapped a picked generation model for a chat model because the
    // turn is TEXT (ADR-218): redirecting it back to the generator would undo that.
    const pickOverridden = authoritativeTurnIntent(payload.turnIntent)?.pickOverridden;
    let effectivePayload =
      pickOverridden === undefined
        ? this.detectVideoOutputModel(this.detectImageOutputModel(payload))
        : payload;
    effectivePayload = await this.detectVideoRequest(
      effectivePayload,
      chronologicalMessages,
      thread?.userId,
    );
    effectivePayload = this.detectImageFollowUp(effectivePayload, thread, chronologicalMessages);
    effectivePayload = this.detectFileGenerationFollowUp(
      effectivePayload,
      thread,
      chronologicalMessages,
    );
    effectivePayload = await this.detectImageFromAttachment(
      effectivePayload,
      chronologicalMessages,
      thread?.userId,
    );
    if (thread?.judgeEnabled) {
      effectivePayload = {
        ...effectivePayload,
        judgeEnabled: true,
        criticEnabled: thread.criticEnabled,
        criticModel: thread.criticEnabled ? thread.criticModel : null,
      };
    }
    return effectivePayload;
  }

  private async runLlmAndStore(
    effectivePayload: MessageRoutedData,
    originalPayload: MessageRoutedData,
    context: AssembledContext,
    threadSettings: ThreadSettings | undefined,
    fileIds: string[] | undefined,
    thread: ChatThread | null,
    chronologicalMessages: ChatMessage[],
    latestUserMetadata: Record<string, unknown> | null,
    contextSave?: ContextSaveRecord,
  ): Promise<void> {
    this.logger.debug(
      `runLlmAndStore: calling LLM execution for ${effectivePayload.selectedProvider}/${effectivePayload.selectedModel}`,
    );
    const read = await this.readOversizedFiles(
      effectivePayload,
      context,
      threadSettings,
      chronologicalMessages,
    );
    const readContext = await this.offerModelResearch(read, thread, latestUserMetadata);
    const executed =
      read.answer ??
      (await this.chatExecutionManager.execute(
        effectivePayload,
        readContext,
        threadSettings,
        this.extractCrawlRetrieval(latestUserMetadata),
      ));
    const promised = await this.finishPromisedSearch({
      executed,
      effectivePayload,
      originalPayload,
      context: readContext,
      threadSettings,
      fileIds,
      thread,
      chronologicalMessages,
      latestUserMetadata,
    });
    const answer = await this.finishLongAnswer(promised, effectivePayload, threadSettings);
    await this.storeAndCompleteAnswer(answer, {
      originalPayload,
      fileIds,
      thread,
      chronologicalMessages,
      contextSave,
    });
  }

  /** A file larger than the model's window is read in parts and answered from complete notes (ADR-231). */
  private async readOversizedFiles(
    payload: MessageRoutedData,
    context: AssembledContext,
    threadSettings: ThreadSettings | undefined,
    messages: ChatMessage[],
  ): Promise<LongInputResult> {
    if (this.longInputReader === undefined || (context.oversizedFiles ?? []).length === 0) {
      return { context, answer: null };
    }
    return this.longInputReader.readAll({
      context,
      payload,
      threadSettings,
      request: latestUserTurnText(messages) ?? '',
    });
  }

  /** An answer cut by the output limit is continued until it ends (ADR-231). */
  private async finishLongAnswer(
    answer: ContinuedAnswer,
    payload: MessageRoutedData,
    threadSettings: ThreadSettings | undefined,
  ): Promise<ContinuedAnswer> {
    if (!this.longOutput?.isCut(answer.response)) {
      return answer;
    }
    const response = await this.longOutput.complete({
      response: answer.response,
      // The rest of an answer is only written: it is not offered another search (ADR-244).
      context: withoutResearchAbility(answer.context),
      payload,
      threadSettings,
      anchor: [...answer.context.threadMessages].reverse().find((m) => m.role === 'USER'),
    });
    return { ...answer, response };
  }

  /** Stores the answer, writes its receipt, ends the stream and publishes the completion. */
  private async storeAndCompleteAnswer(
    answer: ContinuedAnswer,
    turn: {
      originalPayload: MessageRoutedData;
      fileIds: string[] | undefined;
      thread: ChatThread | null;
      chronologicalMessages: ChatMessage[];
      contextSave: ContextSaveRecord | undefined;
    },
  ): Promise<void> {
    const { originalPayload, thread } = turn;
    const llmResponse = this.withLinkableCitations(answer.response, answer.context);
    const assistantMessage = await this.storeAssistantResponse(
      originalPayload,
      llmResponse,
      this.buildStoredContextMetadata(answer.context, llmResponse, turn.fileIds),
      answer.userMetadata,
      turn.contextSave,
    );
    this.writeContextReceipt(
      originalPayload,
      assistantMessage,
      thread,
      answer.context,
      llmResponse,
    );
    await this.updateThreadAfterResponse(originalPayload.threadId, llmResponse);
    this.chatStreamService.emitCompletion(
      originalPayload.threadId,
      llmResponse.provider,
      llmResponse.model,
    );
    this.logAssistantResponse(originalPayload, llmResponse);
    this.publishMessageCompleted(
      originalPayload,
      assistantMessage,
      llmResponse,
      thread,
      turn.chronologicalMessages,
    );
  }

  /**
   * A model that only promised a search is not done (ADR-227): its promise is stored as its own message, the search
   * runs when the user and the plan allow the web, and the model answers again. At most one such round per turn.
   *
   * The first answer's stream is over here, so nothing else holds the thread's Stop key: it is held until the second
   * call takes it, or a Stop pressed during the check or the search did nothing (2026-12-01).
   */
  private async finishPromisedSearch(turn: PromisedSearchTurn): Promise<ContinuedAnswer> {
    const kept: ContinuedAnswer = {
      response: turn.executed,
      context: turn.context,
      userMetadata: turn.latestUserMetadata,
    };
    const userId = turn.thread?.userId;
    if (this.searchContinuation === undefined || userId === undefined) {
      return kept;
    }
    const scope = openStopScope(this.streamCancellation, turn.originalPayload.threadId);
    let held = true;
    const stop: StopScope = {
      stopped: scope.stopped,
      close: () => {
        if (held) {
          held = false;
          scope.close();
        }
      },
    };
    try {
      return await this.continuePromisedSearch(turn, userId, kept, stop);
    } finally {
      stop.close();
    }
  }

  private async continuePromisedSearch(
    turn: PromisedSearchTurn,
    userId: string,
    kept: ContinuedAnswer,
    stop: StopScope,
  ): Promise<ContinuedAnswer> {
    const intent = latestUserTurnText(turn.chronologicalMessages) ?? '';
    const pending = (await this.searchContinuation?.inspect(turn.executed, intent)) ?? null;
    const finished = (): ContinuedAnswer => ({
      ...kept,
      response: withoutResearchRequest(kept.response, turn.context),
    });
    if (pending === null) {
      return finished();
    }
    // The second call is paid like any other: none is made when the token windows have no room left for it.
    if (
      !(await this.accessControlService.hasTokenQuotaRoom(userId, turn.executed.inputTokens ?? 0))
    ) {
      return finished();
    }
    // Stopped during the check.
    if (stop.stopped()) {
      return this.keptAfterStop(turn, pending, finished);
    }
    const promise = await this.storeSearchPromise(turn, pending);
    this.chatStreamService.emitSearchContinuation(turn.originalPayload.threadId);
    try {
      const followUp = await this.contextForPromisedSearch(turn, userId, intent, pending);
      if (stop.stopped()) {
        return { ...followUp, response: stoppedSearchAnswer(turn.executed) };
      }
      // The second call takes the Stop key itself.
      stop.close();
      const response = await this.chatExecutionManager.execute(
        turn.effectivePayload,
        followUp.context,
        turn.threadSettings,
        undefined,
      );
      return { ...followUp, response: withoutResearchRequest(response, turn.context) };
    } finally {
      if (promise !== null) {
        await this.closeSearchPromise(promise, pending);
      }
    }
  }

  /** A turn stopped before its search: what was written stands, but bare tool markup says nothing, so it goes. */
  private keptAfterStop(
    turn: PromisedSearchTurn,
    pending: PendingSearch,
    finished: () => ContinuedAnswer,
  ): ContinuedAnswer {
    const answer = finished();
    return pending.signal === 'markup'
      ? { ...answer, response: stoppedSearchAnswer(turn.executed) }
      : answer;
  }

  /** The promise stays visible while the search runs. Bare tool markup says nothing to a reader, so it is dropped. */
  private async storeSearchPromise(
    turn: PromisedSearchTurn,
    pending: PendingSearch,
  ): Promise<ChatMessage | null> {
    if (pending.signal === 'markup' || turn.executed.content.trim().length === 0) {
      return null;
    }
    const record: SearchContinuationRecord = { status: 'pending', query: pending.query };
    const promise = await this.storeAssistantResponse(
      turn.originalPayload,
      this.withLinkableCitations(turn.executed, turn.context),
      { memoryCount: 0, fileIds: [] },
      turn.latestUserMetadata,
      undefined,
      { searchContinuation: record },
    );
    // The work log so far belongs to the promise; the answer gets the search that follows.
    await this.narration.reset(turn.originalPayload.threadId);
    return promise;
  }

  private async closeSearchPromise(promise: ChatMessage, pending: PendingSearch): Promise<void> {
    const record: SearchContinuationRecord = { status: 'done', query: pending.query };
    await this.chatMessagesRepository.updateMetadata(promise.id, {
      ...(promise.metadata as Record<string, unknown> | null),
      searchContinuation: record,
    });
  }

  /** The second call's context: the search results when allowed and found, else an honest instruction. */
  private async contextForPromisedSearch(
    turn: PromisedSearchTurn,
    userId: string,
    intent: string,
    pending: PendingSearch,
  ): Promise<AnswerContext> {
    const withoutSearch = (note: string): AnswerContext => ({
      context: withContextSaveNote(withoutResearchAbility(turn.context), note),
      userMetadata: turn.latestUserMetadata,
    });
    const gate = await this.gatePromisedSearch(turn, userId, pending);
    if ('note' in gate) {
      return withoutSearch(gate.note);
    }
    const run = await this.runPromisedSearch(turn, userId, intent, gate.pending);
    if (run === null) {
      return withoutSearch(SEARCH_CONTINUATION_NOTE_EMPTY);
    }
    const messages = withPromisedSearch(turn.chronologicalMessages, run);
    const userMetadata = this.extractLatestUserMetadata(messages);
    await this.persistUserResearch(messages, userMetadata);
    const assembled = await this.assembleRoutedContext(
      turn.originalPayload,
      turn.thread,
      messages,
      turn.threadSettings,
      turn.fileIds,
      userMetadata,
    );
    const saveNote = turn.context.saveTurnNote;
    const withSaveNote =
      saveNote === undefined ? assembled : withContextSaveNote(assembled, saveNote);
    // The re-assembly fits the files again; the follow-up keeps what the first answer saw, so notes of a file read in
    // parts (ADR-231) are not replaced by the fitted cut.
    const keptFiles = {
      ...withSaveNote,
      fileContents: turn.context.fileContents,
      oversizedFiles: turn.context.oversizedFiles ?? [],
    };
    const found = withContextSaveNote(keptFiles, SEARCH_CONTINUATION_NOTE_FOUND);
    return { context: await this.withPromisedSearchVideos(found, turn, intent, run), userMetadata };
  }

  /** A video among the pages of a promised search is treated like any other search find (ADR-271). */
  private async withPromisedSearchVideos(
    context: AssembledContext,
    turn: PromisedSearchTurn,
    intent: string,
    run: ResearchRunResponse,
  ): Promise<AssembledContext> {
    if (this.contextGateway === undefined) {
      return context;
    }
    return this.contextGateway.withSearchLinks({
      context,
      userId: context.userId,
      threadId: turn.originalPayload.threadId,
      question: intent,
      urls: searchUrlsOfRun(run),
      settings: turn.threadSettings,
    });
  }

  /** Whether the search a model wants may run: the turn may use the web, and the request passes vetting. */
  private async gatePromisedSearch(
    turn: PromisedSearchTurn,
    userId: string,
    pending: PendingSearch,
  ): Promise<PromisedSearchGate> {
    // A model's own search never leaves the server on a local-only turn.
    const allowed =
      currentLocalOnlyTurn() === undefined &&
      userAllowedWeb(turn.latestUserMetadata) &&
      (await this.accessControlService.hasResearchAccess(userId));
    if (!allowed) {
      return { note: SEARCH_CONTINUATION_NOTE_OFF };
    }
    // The same vetting every surface applies: a model's request is not trusted (ADR-244). Only what the user typed
    // proves a link or a secret: `intent` also carries quoted text.
    const typed = [...turn.chronologicalMessages].reverse().find((m) => m.role === 'USER');
    const query = vettedRequestQuery(
      pending.query,
      typed?.content ?? '',
      turn.context,
      turn.executed,
    );
    if (query === null) {
      this.logger.warn(
        `gatePromisedSearch: research request not searched for thread ${turn.originalPayload.threadId}`,
      );
      return { note: MODEL_RESEARCH_NOTE_LIMIT };
    }
    return { pending: { ...pending, query: pending.query === null ? null : query } };
  }

  /**
   * The search a planner writes from the conversation when the model named none. A model writes it too, reading
   * the same replies and saved memories, so it is vetted like the model's own query; a refused one is not searched
   * and the user's own words are (2026-12-01).
   */
  private async plannedFollowUpQuery(
    turn: PromisedSearchTurn,
    userId: string,
    intent: string,
  ): Promise<string | null> {
    const planned = await this.standaloneSearchQuery(
      userId,
      turn.originalPayload.threadId,
      intent,
      ResearchWorkflow.SEARCH_THEN_FETCH,
    );
    if (planned === undefined) {
      return null;
    }
    const typed = [...turn.chronologicalMessages].reverse().find((m) => m.role === 'USER');
    return vettedRequestQuery(planned, typed?.content ?? '', turn.context, turn.executed);
  }

  private async runPromisedSearch(
    turn: PromisedSearchTurn,
    userId: string,
    intent: string,
    pending: PendingSearch,
  ): Promise<ResearchRunResponse | null> {
    const threadId = turn.originalPayload.threadId;
    const query = pending.query ?? (await this.plannedFollowUpQuery(turn, userId, intent));
    this.chatStreamService.emitResearchStarted(threadId, ResearchWorkflow.SEARCH_THEN_FETCH);
    const providerId = chosenResearchProvider(turn.latestUserMetadata);
    const run = await this.researchOrchestrator.searchPromised(
      {
        userId,
        userToken: '',
        threadId,
        intent,
        ...(providerId === undefined ? {} : { providerId }),
      },
      query,
    );
    if (run !== null) {
      const bundle = this.extractResearchBundle(run);
      this.chatStreamService.emitResearchCompleted(
        threadId,
        bundle.itemCount,
        bundle.toolsUsed,
        bundle.fetchStrategies,
      );
    }
    return run;
  }

  /** The sources are stored on the user message, where the research panel reads them. */
  private async persistUserResearch(
    messages: readonly ChatMessage[],
    userMetadata: Record<string, unknown> | null,
  ): Promise<void> {
    const user = [...messages].reverse().find((message) => message.role === 'USER');
    if (user !== undefined && userMetadata !== null) {
      // A video read while the first answer was written is on the row, not in this older copy.
      const stored = await this.chatMessagesRepository.findById(user.id);
      await this.chatMessagesRepository.updateMetadata(
        user.id,
        keepingMediaLinks(stored?.metadata, userMetadata) as Prisma.InputJsonValue,
      );
    }
  }

  /** The ability to ask for one more search, only for a turn that may use the web for it (ADR-244). */
  private async offerModelResearch(
    read: LongInputResult,
    thread: ChatThread | null,
    userMetadata: Record<string, unknown> | null,
  ): Promise<AssembledContext> {
    const { context } = read;
    // An answer written part by part is already whole.
    if (
      read.answer !== null ||
      this.searchContinuation === undefined ||
      thread === null ||
      currentLocalOnlyTurn() !== undefined ||
      !userAllowedWeb(userMetadata)
    ) {
      return context;
    }
    const offered = withResearchAbility(context);
    return offered !== context && (await this.accessControlService.hasResearchAccess(thread.userId))
      ? offered
      : context;
  }

  /** A turn that asked for research on a plan without it: the model must not invent "latest" facts. */
  private async withNoWebNote(
    context: AssembledContext,
    thread: ChatThread | null,
    userMetadata: Record<string, unknown> | null,
  ): Promise<AssembledContext> {
    if (thread === null || !userAllowedWeb(userMetadata)) {
      return context;
    }
    return (await this.accessControlService.hasResearchAccess(thread.userId))
      ? context
      : withContextSaveNote(context, SEARCH_NOT_AVAILABLE_NOTE);
  }

  /** A researched answer's `【n】` marks become `[n]`, the only form the UI can link to its source. */
  private withLinkableCitations(response: LlmResponse, context: AssembledContext): LlmResponse {
    const sourceCount = context.researchEvidence?.length ?? 0;
    const content = normaliseCitationMarkers(response.content, sourceCount);
    return content === response.content ? response : { ...response, content };
  }

  private buildStoredContextMetadata(
    context: AssembledContext,
    llmResponse: LlmResponse,
    fileIds: string[] | undefined,
  ): StoredContextMetadata {
    // The INJECTED count, not the fetched one. These are different numbers and
    // reporting the fetched one is how the transcript came to claim a memory
    // was in play that the prompt never carried.
    return {
      memoryCount: this.contextAssemblyManager.injectedMemories(context).length,
      fileIds: fileIds ?? [],
      // The sources exactly as the prompt numbered them, so the answer's [n]
      // can be linked — and only linked — through this list. Not when
      // SEARCH_FIRST ran: it adds a SECOND [1]..[k] list to the prompt, so a
      // stored [n] could name the wrong page (ADR-133).
      citations:
        llmResponse.searchFirst?.applied === true
          ? []
          : toStoredCitations(context.researchEvidence),
    };
  }

  // Integration V2 — persist the "why was this used?" receipt asynchronously.
  private writeContextReceipt(
    payload: MessageRoutedData,
    assistantMessage: ChatMessage,
    thread: ChatThread | null,
    context: AssembledContext,
    llmResponse: LlmResponse,
  ): void {
    void this.contextReceiptService
      .write(
        assistantMessage.id,
        payload.threadId,
        thread?.userId ?? 'system',
        receiptFromAssembledContext(context, llmResponse.inputTokens ?? 0),
      )
      .catch((error: unknown) => {
        const msg = error instanceof Error ? error.message : 'unknown';
        this.logger.warn(`runLlmAndStore: receipt write failed — ${msg}`);
      });
  }

  private async subscribeToEvents(): Promise<void> {
    await this.rabbitMQService.subscribe(EventPattern.MESSAGE_ROUTED, async (data: unknown) => {
      await this.onMessageRouted(data);
    });

    await this.rabbitMQService.subscribe(EventPattern.ROUTER_TRACE_EMITTED, (data: unknown) => {
      this.onRouterTraceEmitted(data);
      return Promise.resolve();
    });

    // An administrator exposing or unexposing models invalidates every cached
    // exposure answer in this process. Without it the decision would take up to
    // a cache lifetime to bite, which is long enough for someone to unexpose a
    // model, watch it keep answering, and reasonably conclude it did not work.
    await this.rabbitMQService.subscribe(
      EventPattern.CONNECTOR_MODEL_EXPOSURE_CHANGED,
      (data: unknown) => {
        ModelExposureClient.invalidateAll();
        this.logger.log(
          `onModelExposureChanged: cleared exposure cache — ${JSON.stringify(data ?? {})}`,
        );
        return Promise.resolve();
      },
    );

    this.logger.log('Subscribed to chat execution events');
  }

  /**
   * Renders a published routing trace onto the thread's stream.
   *
   * Parsed rather than cast: the payload crosses a service boundary. A batch
   * with no threadId is dropped — a trace with nowhere to render is not an
   * error, it is a route that had no live stream.
   */
  private onRouterTraceEmitted(data: unknown): void {
    const parsed = routerTraceEmittedSchema.safeParse(data);
    if (!parsed.success) {
      this.logger.warn('Received router.trace.emitted with an unreadable payload');
      return;
    }
    if (!parsed.data.threadId) {
      return;
    }

    const events = parsed.data.events.filter(
      (event): event is NonNullable<typeof event> => event !== null,
    ) as unknown as RouterTraceEvent[];

    this.routerTraceStream.render(parsed.data.threadId, events);
  }

  private async onMessageRouted(data: unknown): Promise<void> {
    const parsed = this.parseMessageRoutedPayload(data);
    if (parsed === null) {
      this.logger.warn('Received message.routed with missing required fields');
      return;
    }
    this.structuredLogger.logAction({
      level: LogLevel.INFO,
      message: `Received routed message for ${parsed.messageId} via ${parsed.selectedProvider}/${parsed.selectedModel}`,
      action: 'message_routed_received',
      service: ChatMessagesService.name,
      messageId: parsed.messageId,
      threadId: parsed.threadId,
      provider: parsed.selectedProvider,
      model: parsed.selectedModel,
    });
    // Routed work has no token: it runs as the app saved when the turn was accepted.
    const client = await this.turnClients?.recall(parsed.messageId);
    try {
      await runWithClientSurface(client, async () => {
        if (await this.runtimeV2LoopManager.tryHandleRouted(parsed)) return;
        await this.handleChatTurn(parsed);
      });
    } catch (error: unknown) {
      const errorMsg = redactProviderText(error instanceof Error ? error.message : 'Unknown error');
      this.logger.error(
        `Failed to handle message.routed for message ${parsed.messageId}: ${errorMsg}`,
      );
      this.structuredLogger.logAction({
        level: LogLevel.ERROR,
        message: `Failed to handle message.routed for message ${parsed.messageId}`,
        action: 'message_routed_error',
        service: ChatMessagesService.name,
        messageId: parsed.messageId,
        threadId: parsed.threadId,
        errorMessage: errorMsg,
      });
    }
  }

  private async markZeroRetentionTurn(
    requested: boolean | undefined,
    threadId: string,
    messageId: string,
  ): Promise<void> {
    if (requested !== true || this.zeroRetention === undefined) return;
    await this.zeroRetention.markChatTurn(threadId, messageId);
  }

  /**
   * Answers an ordinary chat turn, and purges it once it has ended — answered
   * or failed — when its request asked for zero data retention (F055).
   */
  private async handleChatTurn(parsed: MessageRoutedData): Promise<void> {
    const zeroRetention = (await this.zeroRetention?.isChatTurnMarked(parsed.messageId)) === true;
    try {
      if (await this.wasAlreadyAnswered(parsed)) {
        this.logger.warn(
          `handleChatTurn: message ${parsed.messageId} already has its answer; redelivery ignored`,
        );
        return;
      }
      await this.handleMessageRouted(zeroRetention ? { ...parsed, zeroRetention } : parsed);
    } finally {
      if (zeroRetention) await this.zeroRetention?.purgeChatTurn(parsed.threadId, parsed.messageId);
    }
  }

  /**
   * The broker redelivers an event whose consumer restarted before acking it. An answer stored after
   * this event was published is that event's answer, so running it again would charge twice. A
   * regenerate or an edit publishes a newer event, which older answers do not match.
   */
  private async wasAlreadyAnswered(parsed: MessageRoutedData): Promise<boolean> {
    try {
      return await this.chatMessagesRepository.hasAnswerSince(
        parsed.threadId,
        parsed.messageId,
        new Date(parsed.timestamp),
      );
    } catch (error: unknown) {
      this.logger.warn(
        `wasAlreadyAnswered: ${error instanceof Error ? error.message : 'unknown'}; answering`,
      );
      return false;
    }
  }

  private parseMessageRoutedPayload(data: unknown): MessageRoutedData | null {
    const payload = data as Record<string, unknown>;
    const messageId = payload['messageId'] as string | undefined;
    const threadId = payload['threadId'] as string | undefined;
    const selectedProvider = payload['selectedProvider'] as string | undefined;
    const selectedModel = payload['selectedModel'] as string | undefined;
    const routingMode = payload['routingMode'] as string | undefined;
    if (!messageId || !threadId || !selectedProvider || !selectedModel || !routingMode) {
      return null;
    }
    return {
      messageId,
      threadId,
      selectedProvider,
      selectedModel,
      routingMode,
      routerModel: (payload['routerModel'] as string | null | undefined) ?? null,
      fallbackProvider: payload['fallbackProvider'] as string | undefined,
      fallbackModel: payload['fallbackModel'] as string | undefined,
      fallbackChain: payload['fallbackChain'] as
        Array<{ provider: string; model: string }> | undefined,
      timestamp: (payload['timestamp'] as string | undefined) ?? new Date().toISOString(),
      detectedCategory: payload['detectedCategory'] as string | undefined,
      // Phase 6 — workflow live wiring. Routing-service v1 didn't emit
      // these, so undefined is normal and means "execute DIRECT_LLM".
      selectedWorkflow: (payload['selectedWorkflow'] as string | null | undefined) ?? null,
      workflowReason: (payload['workflowReason'] as string | null | undefined) ?? null,
      ...routingRefusalField(payload['routingRefusalCode']),
      // F6 (ADR-119) — only on a manual FILE_GENERATION decision.
      ...fileWriterField(payload['fileWriter']),
      // MANUAL_MODEL smart fallback: what may answer if the pick fails.
      ...pickedModelSubstitutesField(payload['pickedModelSubstitutes']),
      // "use grok to …": the task without the directive, or why the named model was not used.
      ...namedModelFields(payload['namedModelPrompt'], payload['namedModelNotice']),
      // ADR-218: what the turn should produce; absent from an older routing-service.
      ...turnIntentField(payload['turnIntent']),
    };
  }

  // Shared across the process, like ModelExposureClient next to it: a model's
  // context window does not vary by caller, and one cache miss per model beats
  // one per collaborator.
  private readonly modelContextWindow = new ModelContextWindowClient();

  /**
   * Teaches the assembler how big the selected model's prompt may actually be.
   *
   * Without this the composer falls back to a conservative window and sends a
   * short history — correct, but far less than the model can hold. With it, a
   * 256k model is budgeted as a 256k model. Never throws: a routing-service
   * outage must shorten the prompt, not fail the turn.
   */
  private async withModelContextWindow(
    settings: ThreadSettings | undefined,
    provider: string | undefined,
    model: string | undefined,
  ): Promise<ThreadSettings | undefined> {
    if (provider === undefined || model === undefined) {
      return settings;
    }
    const contextWindowTokens = await this.modelContextWindow.findContextWindowTokens(
      provider,
      model,
    );
    return { ...(settings ?? {}), provider, contextWindowTokens };
  }

  private extractThreadSettings(thread: ChatThread | null): ThreadSettings | undefined {
    return !thread
      ? undefined
      : {
          systemPrompt: thread.systemPrompt,
          temperature: thread.temperature,
          maxTokens: thread.maxTokens,
          judgeModel: thread.judgeModel,
          useCrossThreadContext: thread.useCrossThreadContext,
          useMemory: thread.useMemory,
          useContext: thread.useContext,
          criticEnabled: thread.criticEnabled,
          criticModel: thread.criticModel,
          qualityThreshold: thread.qualityThreshold,
          maxReRouteAttempts: thread.maxReRouteAttempts,
        };
  }

  private resolveRoutedMessageWindow(
    messages: ChatMessage[],
    routedMessageId: string,
  ): ChatMessage[] {
    const routedMessageIndex = messages.findIndex(
      (message) => message.id === routedMessageId && message.role === 'USER',
    );
    if (routedMessageIndex < 0) {
      throw new BusinessException(
        'The routed user message is no longer available in the conversation window',
        'ROUTED_MESSAGE_NOT_FOUND',
        HttpStatus.CONFLICT,
      );
    }
    return messages.slice(0, routedMessageIndex + 1);
  }

  private extractFileIdsFromMessages(messages: ChatMessage[]): string[] | undefined {
    const latestUserMsg = [...messages].reverse().find((m) => m.role === 'USER');
    const metadata = latestUserMsg?.metadata as Record<string, unknown> | null;
    return Array.isArray(metadata?.['fileIds']) ? (metadata['fileIds'] as string[]) : undefined;
  }

  private extractLatestUserMetadata(messages: ChatMessage[]): Record<string, unknown> | null {
    const latestUserMsg = [...messages].reverse().find((m) => m.role === 'USER');
    return (latestUserMsg?.metadata as Record<string, unknown> | null) ?? null;
  }

  private async storeErrorResponse(
    payload: MessageRoutedData,
    errorMsg: string,
    errorCode?: string,
    errorMessageKey?: string,
    suggestedModels?: SuggestedModel[],
  ): Promise<ChatMessage> {
    return this.chatMessagesRepository.create({
      threadId: payload.threadId,
      role: 'ASSISTANT',
      content: `⚠️ ${errorMsg}`,
      provider: payload.selectedProvider,
      model: payload.selectedModel,
      routingMode: payload.routingMode as RoutingMode,
      routerModel: payload.routerModel ?? null,
      usedFallback: true,
      metadata: {
        error: true,
        sourceMessageId: payload.messageId,
        ...(errorCode === undefined ? {} : { errorCode }),
        ...(errorMessageKey === undefined ? {} : { errorMessageKey }),
        // The picked model and every substitute failed: the bubble renders these
        // as one-click retries after a refresh, too.
        ...(suggestedModels === undefined ? {} : { suggestedModels }),
      },
    });
  }

  private async storeAssistantResponse(
    payload: MessageRoutedData,
    llmResponse: LlmResponse,
    contextMetadata?: StoredContextMetadata,
    latestUserMetadata?: Record<string, unknown> | null,
    contextSave?: ContextSaveRecord,
    extraMetadata?: Record<string, unknown>,
  ): Promise<ChatMessage> {
    const hasVisibleContent = llmResponse.content.trim().length > 0;
    const storedContent = hasVisibleContent
      ? llmResponse.content
      : 'Warning: no visible final answer was produced for this reply. Please regenerate to retry.';
    const researchSummary = this.extractResearchSummary(latestUserMetadata);
    const progressSummary = this.buildStoredProgressSummary(payload, llmResponse, researchSummary);
    const routeRoadmap = this.buildRouteRoadmap(payload, llmResponse, researchSummary);
    const metadata = this.buildAssistantMetadata({
      payload,
      llmResponse,
      contextMetadata,
      latestUserMetadata,
      hasVisibleContent,
      routeRoadmap,
      progressSummary,
      contextSave,
    });
    // The turn's narrated work log becomes part of the answer, so "crawling ...
    // 14 pages read ... back to the AI" is still there after a refresh. Stored
    // as its own key and rendered as its own collapsible block, so the answer
    // stays a separate bubble.
    const narration = await this.narration.read(payload.threadId);
    if (narration.length > 0) {
      metadata['narration'] = narration;
    }
    Object.assign(metadata, extraMetadata ?? {});
    const stored = await this.chatMessagesRepository.create({
      threadId: payload.threadId,
      role: 'ASSISTANT',
      content: storedContent,
      provider: llmResponse.provider,
      model: llmResponse.model,
      routingMode: payload.routingMode as RoutingMode,
      routerModel: payload.routingMode === 'AUTO' ? (payload.routerModel ?? null) : null,
      inputTokens: llmResponse.inputTokens,
      outputTokens: llmResponse.outputTokens,
      latencyMs: llmResponse.latencyMs,
      usedFallback: llmResponse.usedFallback,
      metadata: metadata as Prisma.InputJsonValue,
    });
    if (llmResponse.imageGenerationId) {
      void this.linkImageGeneration(llmResponse.imageGenerationId, payload.threadId, stored.id);
    }
    this.linkToolMedia(llmResponse, payload.threadId, stored.id);
    return stored;
  }

  /**
   * Fills the image row's `assistantMessageId` with the message that shows its
   * card (batch 10a). The generation was dispatched before this message
   * existed, so it is linked now. Fire-and-forget; the thread's owner is the
   * owner image-service checks against. Never throws.
   */
  /** Images and videos a tool-calling chat model made: the same owner link, one per card. */
  private linkToolMedia(llmResponse: LlmResponse, threadId: string, messageId: string): void {
    for (const id of imageGenerationIds(llmResponse.mediaGenerations)) {
      void this.linkImageGeneration(id, threadId, messageId);
    }
    for (const kind of [MediaKind.VIDEO, MediaKind.AUDIO]) {
      for (const id of mediaGenerationIds(llmResponse.mediaGenerations, kind)) {
        void this.linkMediaGeneration(kind, id, threadId, messageId);
      }
    }
  }

  /** The video or audio row's assistant message id, like the image link. Never throws. */
  private async linkMediaGeneration(
    kind: MediaKind,
    generationId: string,
    threadId: string,
    assistantMessageId: string,
  ): Promise<void> {
    try {
      const thread = await this.chatThreadsRepository.findById(threadId);
      if (thread === null) return;
      await linkMedia(kind, generationId, thread.userId, assistantMessageId);
    } catch (error: unknown) {
      this.logger.warn(
        `linkMediaGeneration: ${kind} generation=${generationId} not linked - ${error instanceof Error ? error.message : 'error'}`,
      );
    }
  }

  private async linkImageGeneration(
    generationId: string,
    threadId: string,
    assistantMessageId: string,
  ): Promise<void> {
    if (this.imageGenerationLink === undefined) return;
    try {
      const thread = await this.chatThreadsRepository.findById(threadId);
      if (thread === null) return;
      await this.imageGenerationLink.linkAssistantMessage(
        generationId,
        thread.userId,
        assistantMessageId,
      );
    } catch (error: unknown) {
      this.logger.warn(
        `linkImageGeneration: generation=${generationId} not linked — ${error instanceof Error ? error.message : 'error'}`,
      );
    }
  }

  private buildRouteRoadmap(
    payload: MessageRoutedData,
    llmResponse: LlmResponse,
    researchSummary: ResearchExecutionSummary | null,
  ): RouteRoadmap {
    return {
      routingMode: payload.routingMode,
      routerModel: payload.routerModel ?? null,
      selectedProvider: payload.selectedProvider,
      selectedModel: payload.selectedModel,
      finalProvider: llmResponse.provider,
      finalModel: llmResponse.model,
      finalDisplayName: llmResponse.model,
      steps: this.buildRouteRoadmapSteps(payload, llmResponse, researchSummary),
      research: researchSummary,
      confidence: payload.confidence ?? null,
      costClass: payload.costClass ?? null,
    };
  }

  private buildRouteRoadmapSteps(
    payload: MessageRoutedData,
    llmResponse: LlmResponse,
    researchSummary: ResearchExecutionSummary | null,
  ): RouteRoadmap['steps'] {
    const researchStep: RouteRoadmap['steps'] =
      researchSummary !== null
        ? [
            {
              stage: 'research' as const,
              provider: 'research-service',
              model: researchSummary.workflow,
              displayName: 'Research workflow',
              description: `${String(researchSummary.itemCount)} evidence items collected`,
            },
          ]
        : [];
    const executionStep = {
      stage: 'execution' as const,
      provider: llmResponse.provider,
      model: llmResponse.model,
      displayName: llmResponse.model,
    };
    return payload.routingMode === 'AUTO' && payload.routerModel
      ? [
          {
            stage: 'router' as const,
            provider: 'local-ollama',
            model: payload.routerModel,
            displayName: payload.routerModel,
          },
          {
            stage: 'decision' as const,
            provider: payload.selectedProvider,
            model: payload.selectedModel,
          },
          ...researchStep,
          executionStep,
        ]
      : [...researchStep, executionStep];
  }

  /**
   * Persists the chain of thought the model streamed.
   *
   * Reasoning was produced by the stream executor, shown live, and then thrown
   * away — so refreshing the page lost it, and reopening a thread the next day
   * showed an answer with no trace of how it was reached.
   *
   * Capped, because a reasoning model can emit more thinking than answer and
   * this rides in a JSONB column read on every message page. Truncation is
   * visible rather than silent, matching how the snapshot sanitizer handles an
   * over-long message.
   */
  private buildReasoningMetaPart(llmResponse: LlmResponse): Record<string, unknown> {
    const reasoning = llmResponse.reasoning?.trim();
    return reasoning === undefined || reasoning.length === 0
      ? {}
      : {
          reasoning:
            reasoning.length <= MAX_STORED_REASONING_CHARS
              ? reasoning
              : `${reasoning.slice(0, MAX_STORED_REASONING_CHARS)}

…`,
        };
  }

  private buildAssistantMetadata(args: {
    payload: MessageRoutedData;
    llmResponse: LlmResponse;
    contextMetadata?: StoredContextMetadata;
    latestUserMetadata?: Record<string, unknown> | null;
    hasVisibleContent: boolean;
    routeRoadmap: RouteRoadmap;
    progressSummary: StoredProgressSummaryStep[];
    contextSave?: ContextSaveRecord;
  }): Record<string, unknown> {
    const {
      payload,
      llmResponse,
      contextMetadata,
      latestUserMetadata,
      hasVisibleContent,
      routeRoadmap,
      progressSummary,
      contextSave,
    } = args;
    return {
      // The saved card renders from this (ADR-134).
      ...(contextSave === undefined ? {} : { contextSave }),
      ...this.buildContextMetaPart(contextMetadata),
      ...this.buildResearchMetaPart(latestUserMetadata),
      ...this.buildResearchTranscriptMetaPart(latestUserMetadata),
      ...this.buildGenerationMetaPart(llmResponse),
      ...this.buildReasoningMetaPart(llmResponse),
      sourceMessageId: payload.messageId,
      // What the user asked for versus what actually answered. With AUTO the
      // two differ whenever the chain falls over, and the transcript only ever
      // recorded the winner — so a reply that quietly came from the third
      // provider was indistinguishable from one the router picked first.
      requestedRoutingMode: payload.routingMode,
      requestedProvider: payload.selectedProvider,
      requestedModel: payload.selectedModel,
      respondedProvider: llmResponse.provider,
      respondedModel: llmResponse.model,
      ...this.buildReRouteMetaPart(llmResponse),
      ...this.buildFastPathMetaPart(llmResponse),
      ...this.buildTokenUsageMetaPart(llmResponse),
      ...this.buildWorkflowMetaPart(llmResponse, payload),
      ...this.buildTruncationMetaPart(llmResponse),
      ...this.buildFileDeliveryMetaPart(llmResponse),
      ...this.buildPaygMetaPart(llmResponse),
      ...this.buildFallbackMetaPart(llmResponse, payload),
      ...this.buildToolTranscriptMetaPart(llmResponse),
      ...buildToolMetaPart(llmResponse),
      ...(!hasVisibleContent ? { emptyContent: true } : {}),
      ...this.buildDisplayNameMetaPart(latestUserMetadata),
      routeRoadmap,
      progressSummary,
      ...(llmResponse.judgeRefereeMetadata ?? {}),
    };
  }

  // A substitute answered for the user's picked model, or a credit model was
  // refused and an included one answered: the bubble says so. Also the turn's
  // intent (ADR-218): `turnIntent` for observability, and `intentPickOverridden`
  // when a chat model answered a TEXT turn instead of the picked generator.
  private buildFallbackMetaPart(
    llmResponse: LlmResponse,
    payload: MessageRoutedData,
  ): Record<string, unknown> {
    return {
      ...buildTurnIntentMetaPart(payload.turnIntent),
      ...(llmResponse.pickedModelFallback === undefined
        ? {}
        : { pickedModelFallback: llmResponse.pickedModelFallback }),
      ...(llmResponse.creditFallback === undefined
        ? {}
        : { creditFallback: llmResponse.creditFallback }),
    };
  }

  // What each attachment actually was for the lane that answered — the same
  // `metadata.fileDelivery` shape compare writes (ADR-120). Single chat used to
  // record nothing, so "did the model see my image?" had no answer after the
  // fact. Absent on turns with no attachments.
  // `helperExecutions` names the helper models that worked for the lane (the
  // vision helper, ADR-120 batch 5). The message's provider/model stay the
  // conversational model's; they are never overwritten by a helper.
  private buildFileDeliveryMetaPart(llmResponse: LlmResponse): Record<string, unknown> {
    const helperExecutions = llmResponse.helperExecutions ?? [];
    return {
      ...(llmResponse.fileDelivery === undefined || llmResponse.fileDelivery.length === 0
        ? {}
        : { fileDelivery: llmResponse.fileDelivery }),
      ...(helperExecutions.length > 0 ? { helperExecutions } : {}),
      // What each video's frames showed, so a follow-up still knows (rules/42 item 26).
      ...(llmResponse.videoObservations === undefined
        ? {}
        : { videoObservations: llmResponse.videoObservations }),
    };
  }

  // Records that the answer was shortened to fit the user's remaining
  // pay-as-you-go credit, so the notice survives a page refresh. The live SSE
  // frame is gone by then, and a short answer with no explanation reads as the
  // model being bad rather than the wallet being empty. Absent on every
  // unclamped reply so existing metadata is untouched.
  private buildPaygMetaPart(llmResponse: LlmResponse): Record<string, unknown> {
    return llmResponse.paygClamped === true ? { paygClamped: true } : {};
  }

  // Persists the Ollama Cloud agentic tool-call transcript so the FE can
  // render an expandable "Used X web tools" badge under the assistant
  // message after a page refresh. Empty when the model did not call any
  // tools (the common path for non-agentic models).
  private buildToolTranscriptMetaPart(llmResponse: LlmResponse): Record<string, unknown> {
    return llmResponse.toolTranscript === undefined
      ? {}
      : { toolTranscript: llmResponse.toolTranscript };
  }

  // Persists the lightweight ResearchEnricherManager transcript so the FE can
  // render an expandable "Used N web sources" badge under the assistant
  // message after a page refresh. Empty when research was NONE / undefined or
  // when the enricher failed without producing a transcript. Distinct from
  // the heavy `metadata.research` bundle (full EvidenceBundle from
  // /research/runs) — this is the flat source list with per-run latency and
  // warnings, mirroring the buildToolTranscriptMetaPart pattern. When the
  // USER message carries the heavy bundle but no explicit transcript
  // (normal-chat path that ran the workflow runner instead of the enricher),
  // we synthesize a transcript from the bundle so every flow that touched
  // research surfaces the same shape on the assistant message.
  private buildResearchTranscriptMetaPart(
    latestUserMetadata: Record<string, unknown> | null | undefined,
  ): Record<string, unknown> {
    if (!latestUserMetadata) {
      return {};
    }
    const transcript = latestUserMetadata['researchTranscript'];
    if (transcript !== undefined && transcript !== null && typeof transcript === 'object') {
      return { researchTranscript: transcript };
    }
    const synthesized = this.synthesizeTranscriptFromBundle(latestUserMetadata);
    return synthesized !== null ? { researchTranscript: synthesized } : {};
  }

  // Builds a transcript-shaped record from the heavy `metadata.research.bundle`
  // payload persisted by the workflow runner. Lets the normal-chat path
  // expose the same `researchTranscript` shape on the assistant message
  // without invoking the lightweight enricher twice.
  private synthesizeTranscriptFromBundle(
    latestUserMetadata: Record<string, unknown>,
  ): ResearchTranscript | null {
    const researchRecord = this.readNestedObject(latestUserMetadata, 'research');
    if (researchRecord === null) {
      return null;
    }
    const mode = this.readMetaString(researchRecord, 'mode');
    if (mode === undefined) {
      return null;
    }
    const bundleRecord = this.readNestedObject(researchRecord, 'bundle');
    if (bundleRecord === null) {
      return this.emptyTranscript(
        this.coerceResearchMode(mode),
        this.readMetaString(latestUserMetadata, 'modelDisplayName') ?? '',
      );
    }
    const items = recordGet(bundleRecord, 'items');
    const sources: ResearchTranscriptSource[] = Array.isArray(items)
      ? items
          .filter(
            (item): item is Record<string, unknown> => item !== null && typeof item === 'object',
          )
          .map((item) => this.toTranscriptSource(item))
      : [];
    const warnings = this.readStringArray(bundleRecord, 'warnings');
    // Counted from what the run actually did, never assumed. These two were
    // hardcoded zeros, so the panel rendered "0 searches / 0 fetches" directly
    // underneath "Used 4 sources" — three numbers, none of them measured.
    const toolsUsed = this.readStringArray(bundleRecord, 'toolsUsed');
    return {
      mode: this.coerceResearchMode(mode),
      query: this.readMetaString(bundleRecord, 'intent') ?? '',
      sources,
      latencyMs: 0,
      warnings,
      searchRequestCount: toolsUsed.filter((tool) => tool === 'web_search').length,
      fetchRequestCount: toolsUsed.filter((tool) => tool === 'web_fetch').length,
      // Pages whose CONTENT reached the model, not links that were listed.
      pagesRead: sources.filter((source) => source.source === 'fetch' || source.source === 'scrape')
        .length,
      linksFound: sources.filter((source) => source.source === 'search').length,
    };
  }

  private emptyTranscript(mode: ResearchMode, query: string): ResearchTranscript {
    return {
      mode,
      query,
      sources: [],
      latencyMs: 0,
      warnings: [],
      searchRequestCount: 0,
      fetchRequestCount: 0,
      pagesRead: 0,
      linksFound: 0,
    };
  }

  private toTranscriptSource(item: Record<string, unknown>): ResearchTranscriptSource {
    const title = this.readMetaString(item, 'title') ?? this.readMetaString(item, 'url') ?? '';
    const url = this.readMetaString(item, 'url') ?? '';
    const snippet = this.readMetaString(item, 'snippet');
    const score = this.readMetaNumber(item, 'confidence');
    const source = this.readMetaString(item, 'source');
    // `extracted` was dropped here, so the "Show sources" expander could never
    // display extracted text on the normal chat path however well extraction
    // had worked.
    const extracted = this.readMetaString(item, 'extracted');
    return {
      title,
      url,
      ...(snippet !== undefined ? { snippet } : {}),
      ...(extracted !== undefined ? { extracted } : {}),
      ...(score !== undefined ? { score } : {}),
      ...(source !== undefined ? { source } : {}),
    };
  }

  // Maps the workflow-runner's `mode` string (which may be one of the
  // ResearchWorkflow enum values like SEARCH_ONLY) onto the lightweight
  // ResearchMode enum used by the enricher. Unrecognized values default to
  // SEARCH so the FE always sees a valid mode.
  private coerceResearchMode(raw: string): ResearchMode {
    if (raw === ResearchMode.NONE || raw === ResearchMode.SEARCH) {
      return raw;
    }
    return raw === ResearchMode.SEARCH_FETCH || raw === ResearchMode.SEARCH_EXTRACT
      ? raw
      : ResearchMode.SEARCH;
  }

  // Bug-hunt 2026-05-31, Fix 2 — surface mid-sentence truncation in the
  // assistant message metadata so the FE can render a "context exhausted
  // — raise ctx_size or shorten prompt" banner instead of silently
  // showing the cut-off reply. The flag is additive; existing consumers
  // that don't know about it ignore unknown metadata keys.
  private buildTruncationMetaPart(llmResponse: LlmResponse): Record<string, unknown> {
    return llmResponse.finishReason !== 'length' ? {} : { truncatedAtContextLimit: true };
  }

  // Feature 2 — persists token usage transparency on the assistant message so
  // the FE can show whether counts were native or estimated and which context
  // produced them, surviving a page refresh.
  private buildTokenUsageMetaPart(llmResponse: LlmResponse): Record<string, unknown> {
    return llmResponse.imageGenerationId ||
      llmResponse.videoGenerationId ||
      llmResponse.fileGenerationId
      ? {}
      : {
          tokenContext: llmResponse.tokenContext ?? TokenLedgerContext.CHAT,
          ...(llmResponse.tokenEstimated === undefined
            ? {}
            : { tokenEstimated: llmResponse.tokenEstimated }),
          ...(llmResponse.tokenSource === undefined
            ? {}
            : { tokenSource: llmResponse.tokenSource }),
        };
  }

  // Phase 6 — persists workflow + search-first outcome on the assistant
  // message so the FE can render the workflow badge after a page refresh
  // without re-querying the routing service.
  private buildWorkflowMetaPart(
    llmResponse: LlmResponse,
    payload: MessageRoutedData,
  ): Record<string, unknown> {
    const workflow = llmResponse.workflow ?? payload.selectedWorkflow ?? null;
    const workflowReason = llmResponse.workflowReason ?? payload.workflowReason ?? null;
    return workflow === null && llmResponse.searchFirst === undefined
      ? {}
      : {
          ...(workflow === null ? {} : { workflow }),
          ...(workflowReason === null ? {} : { workflowReason }),
          ...(llmResponse.searchFirst === undefined
            ? {}
            : { searchFirst: llmResponse.searchFirst }),
        };
  }

  private buildContextMetaPart(
    contextMetadata: StoredContextMetadata | undefined,
  ): Record<string, unknown> {
    if (!contextMetadata) return {};
    const citations = contextMetadata.citations ?? [];
    return {
      memoryCount: contextMetadata.memoryCount,
      fileIds: contextMetadata.fileIds,
      ...(citations.length > 0 ? { citations } : {}),
    };
  }

  private buildResearchMetaPart(
    latestUserMetadata: Record<string, unknown> | null | undefined,
  ): Record<string, unknown> {
    const persistedResearch = this.extractPersistedResearch(latestUserMetadata);
    return persistedResearch !== null ? { research: persistedResearch } : {};
  }

  private buildGenerationMetaPart(llmResponse: LlmResponse): Record<string, unknown> {
    if (llmResponse.imageGenerationId) {
      return { type: 'image_generation', generationId: llmResponse.imageGenerationId };
    }
    if (llmResponse.videoGenerationId) {
      return { type: 'video_generation', generationId: llmResponse.videoGenerationId };
    }
    if (llmResponse.fileGenerationId) {
      return { type: 'file_generation', generationId: llmResponse.fileGenerationId };
    }
    // The plan's AI-file allowance was used: the chat shows a translated
    // notice from these numbers (ADR-110).
    if (llmResponse.planFeatureRefusal) {
      // The plan lacks the media feature the turn needed (ADR-122); the chat
      // renders a translated upgrade notice keyed on `planFeature`.
      return {
        type: PLAN_FEATURE_REFUSAL_METADATA_TYPE,
        planFeature: llmResponse.planFeatureRefusal.feature,
      };
    }
    if (llmResponse.imageMaskRefusal) {
      // image-service refused the drawn mask (422); the chat renders a translated notice.
      return {
        type: IMAGE_MASK_REFUSAL_METADATA_TYPE,
        maskRefusalCode: llmResponse.imageMaskRefusal.code,
      };
    }
    return llmResponse.fileLimit ? { type: 'file_limit', fileLimit: llmResponse.fileLimit } : {};
  }

  private buildReRouteMetaPart(llmResponse: LlmResponse): Record<string, unknown> {
    return !llmResponse.reRouted
      ? {}
      : {
          reRouted: true,
          originalProvider: llmResponse.originalProvider,
          originalModel: llmResponse.originalModel,
          originalScore: llmResponse.originalScore,
          reRouteAttempts: llmResponse.reRouteAttempts,
          reRouteReasons: llmResponse.reRouteReasons,
        };
  }

  private buildFastPathMetaPart(llmResponse: LlmResponse): Record<string, unknown> {
    return {
      ...(llmResponse.fastPathUsed ? { fastPathUsed: true } : {}),
      ...(llmResponse.fastPathEscalated ? { fastPathEscalated: true } : {}),
      ...(llmResponse.executionPath ? { executionPath: llmResponse.executionPath } : {}),
      ...(llmResponse.targetLatencyMs ? { targetLatencyMs: llmResponse.targetLatencyMs } : {}),
    };
  }

  private buildDisplayNameMetaPart(
    latestUserMetadata: Record<string, unknown> | null | undefined,
  ): Record<string, unknown> {
    const value = recordGet(latestUserMetadata ?? null, 'modelDisplayName');
    return typeof value === 'string' && value.length > 0
      ? { requestedModelDisplayName: value }
      : {};
  }

  private buildStoredProgressSummary(
    payload: MessageRoutedData,
    llmResponse: LlmResponse,
    researchSummary: ResearchExecutionSummary | null,
  ): StoredProgressSummaryStep[] {
    const modelActor = `${llmResponse.provider} / ${llmResponse.model}`;
    const steps: StoredProgressSummaryStep[] = [this.buildRequestAcceptedStep()];
    if (payload.routingMode === 'AUTO') {
      steps.push(this.buildRoutingStep(payload.routerModel));
    }
    if (researchSummary !== null) {
      steps.push(this.buildResearchStep(researchSummary));
    }
    steps.push(this.buildModelSelectedStep(llmResponse, modelActor));
    if (llmResponse.judgeRefereeMetadata !== undefined) {
      steps.push(this.buildJudgeStep(llmResponse.judgeRefereeMetadata));
    }
    steps.push(this.buildResponseCompleteStep(modelActor));
    return steps;
  }

  private buildRequestAcceptedStep(): StoredProgressSummaryStep {
    return {
      label: 'Request accepted',
      description: 'Claw received your message and queued execution.',
      actorType: 'request',
      actorName: 'Claw',
      status: 'completed',
    };
  }

  private buildRoutingStep(routerModel: string | null | undefined): StoredProgressSummaryStep {
    return {
      label: 'Routing request',
      description: 'The router selected the execution path for this message.',
      actorType: 'router',
      actorName: routerModel ?? 'Auto router',
      status: 'completed',
    };
  }

  private buildResearchStep(researchSummary: ResearchExecutionSummary): StoredProgressSummaryStep {
    return {
      label: 'Gathering evidence',
      description: `${String(researchSummary.itemCount)} evidence items collected with ${researchSummary.toolsUsed.join(', ') || 'research tools'}.${researchSummary.fetchStrategies.length > 0 ? ` Pages read via ${researchSummary.fetchStrategies.join(', ')}.` : ''}`,
      actorType: 'system',
      actorName: 'Research workflow',
      status: 'completed',
    };
  }

  private buildModelSelectedStep(
    llmResponse: LlmResponse,
    modelActor: string,
  ): StoredProgressSummaryStep {
    return {
      label: 'Model selected',
      description: `${llmResponse.provider}/${llmResponse.model} prepared the response.`,
      actorType: 'model',
      actorName: modelActor,
      status: 'completed',
    };
  }

  private buildJudgeStep(
    judge: NonNullable<LlmResponse['judgeRefereeMetadata']>,
  ): StoredProgressSummaryStep {
    return {
      label: 'Verifying answer',
      description: `Judge decision: ${judge.judgeDecision}.`,
      actorType: 'judge',
      actorName: judge.judgeModel,
      status: 'completed',
    };
  }

  private buildResponseCompleteStep(modelActor: string): StoredProgressSummaryStep {
    return {
      label: 'Response complete',
      description: 'The final answer was stored successfully.',
      actorType: 'model',
      actorName: modelActor,
      status: 'completed',
    };
  }

  private extractResearchSummary(
    latestUserMetadata?: Record<string, unknown> | null,
  ): ResearchExecutionSummary | null {
    const researchRecord = this.readNestedObject(latestUserMetadata ?? null, 'research');
    if (researchRecord === null) {
      return null;
    }
    const bundleRecord = this.readNestedObject(researchRecord, 'bundle');
    return bundleRecord === null
      ? null
      : {
          runId: this.readMetaString(researchRecord, 'runId') ?? 'unknown',
          workflow: this.readMetaString(researchRecord, 'mode') ?? 'unknown',
          toolsUsed: this.readStringArray(bundleRecord, 'toolsUsed'),
          helperModels: this.readStringArray(bundleRecord, 'helperModels'),
          itemCount: this.readArrayLength(bundleRecord, 'items'),
          warningCount: this.readArrayLength(bundleRecord, 'warnings'),
          fetchStrategies: fetchStrategiesOf(this.readUnknownArray(bundleRecord, 'items')),
        };
  }

  private readStringArray(source: Record<string, unknown>, key: string): string[] {
    const value = recordGet(source, key);
    return Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : [];
  }

  private readUnknownArray(source: Record<string, unknown>, key: string): unknown[] {
    const value = recordGet(source, key);
    return Array.isArray(value) ? value : [];
  }

  private readArrayLength(source: Record<string, unknown>, key: string): number {
    const value = recordGet(source, key);
    return Array.isArray(value) ? value.length : 0;
  }

  private extractPersistedResearch(
    latestUserMetadata?: Record<string, unknown> | null,
  ): Record<string, unknown> | null {
    const research = latestUserMetadata?.['research'];
    return research === null || typeof research !== 'object'
      ? null
      : (research as Record<string, unknown>);
  }

  private extractResearchBundle(run: ResearchRunResponse): ResearchExecutionSummary {
    const bundle = run.bundle as Record<string, unknown>;
    const toolsUsed = Array.isArray(bundle['toolsUsed'])
      ? bundle['toolsUsed'].filter((tool): tool is string => typeof tool === 'string')
      : [];
    const helperModels = Array.isArray(bundle['helperModels'])
      ? bundle['helperModels'].filter((model): model is string => typeof model === 'string')
      : [];

    return {
      runId: run.id,
      workflow: run.workflow,
      toolsUsed,
      helperModels,
      itemCount: Array.isArray(bundle['items']) ? bundle['items'].length : 0,
      warningCount: Array.isArray(bundle['warnings']) ? bundle['warnings'].length : 0,
      fetchStrategies: fetchStrategiesOf(Array.isArray(bundle['items']) ? bundle['items'] : []),
    };
  }

  private async updateThreadAfterResponse(
    threadId: string,
    llmResponse: LlmResponse,
  ): Promise<void> {
    const title = await this.resolveDerivedTitle(threadId);
    await this.chatThreadsRepository.update(threadId, {
      lastProvider: llmResponse.provider,
      lastModel: llmResponse.model,
      ...(title === null ? {} : { title }),
    });
  }

  /**
   * Names an unnamed thread after its opening message.
   *
   * Only ever fills a blank. A title the person typed, or one derived on an
   * earlier turn, is never overwritten — a thread that renamed itself as the
   * conversation moved on would be unfindable in the list.
   *
   * Derived rather than model-written on purpose: every call in this service
   * runs through the token-deduction chokepoint, so asking a model for a title
   * would spend the user's own allowance on a cosmetic field.
   */
  private async resolveDerivedTitle(threadId: string): Promise<string | null> {
    const thread = await this.chatThreadsRepository.findById(threadId);
    if (thread === null || (thread.title ?? '').trim().length > 0) {
      return null;
    }

    const opening = await this.chatMessagesRepository.findAllByThreadIdAscending(
      threadId,
      THREAD_TITLE_SCAN_LIMIT,
    );
    // The first row is usually the user's, but a thread can open with a system
    // row and a research run writes a placeholder before the answer.
    const firstUserMessage = opening.find((message) => message.role === MessageRole.USER);
    return firstUserMessage === undefined ? null : deriveThreadTitle(firstUserMessage.content);
  }

  private logAssistantResponse(payload: MessageRoutedData, llmResponse: LlmResponse): void {
    this.structuredLogger.logAction({
      level: LogLevel.INFO,
      message: `Assistant response stored for message ${payload.messageId}`,
      action: 'assistant_response_stored',
      service: ChatMessagesService.name,
      messageId: payload.messageId,
      threadId: payload.threadId,
      provider: llmResponse.provider,
      model: llmResponse.model,
      latencyMs: llmResponse.latencyMs,
      ...(llmResponse.reRouted
        ? {
            reRouted: true,
            originalProvider: llmResponse.originalProvider,
            originalModel: llmResponse.originalModel,
            originalScore: llmResponse.originalScore,
            reRouteAttempts: llmResponse.reRouteAttempts,
          }
        : {}),
      ...(llmResponse.judgeRefereeMetadata
        ? {
            judgeDecision: llmResponse.judgeRefereeMetadata.judgeDecision,
            criticModel: llmResponse.judgeRefereeMetadata.criticModel,
            judgeModel: llmResponse.judgeRefereeMetadata.judgeModel,
            criticScore: llmResponse.judgeRefereeMetadata.criticScore,
            judgeConfidence: llmResponse.judgeRefereeMetadata.judgeConfidence,
          }
        : {}),
      ...(payload.routerModel ? { metadata: { routerModel: payload.routerModel } } : {}),
    });
  }

  private publishMessageCompleted(
    payload: MessageRoutedData,
    assistantMessage: ChatMessage,
    llmResponse: LlmResponse,
    thread: ChatThread | null,
    messages: ChatMessage[],
    outcomeOverrides?: MessageCompletedOutcomeOverrides,
  ): void {
    const lastUserMsg = [...messages].reverse().find((m) => m.role === 'USER');
    void this.rabbitMQService.publish(EventPattern.MESSAGE_COMPLETED, {
      messageId: payload.messageId,
      threadId: payload.threadId,
      assistantMessageId: assistantMessage.id,
      userId: thread?.userId,
      // SEC-006: a chat with memory off is not a memory SOURCE either.
      useMemory: thread?.useMemory ?? true,
      provider: llmResponse.provider,
      model: llmResponse.model,
      inputTokens: llmResponse.inputTokens,
      outputTokens: llmResponse.outputTokens,
      latencyMs: llmResponse.latencyMs,
      usedFallback: llmResponse.usedFallback,
      routingMode: payload.routingMode as RoutingMode,
      detectedCategory: payload.detectedCategory,
      ...this.buildPublishContentPart(payload, assistantMessage, lastUserMsg),
      timestamp: new Date().toISOString(),
      ...this.buildPublishOutcomePart(outcomeOverrides),
      ...this.buildPublishTokenPart(llmResponse),
      ...(outcomeOverrides?.errorMessage ? { errorMessage: outcomeOverrides.errorMessage } : {}),
      ...(payload.routerModel ? { routerModel: payload.routerModel } : {}),
      ...this.buildFastPathMetaPart(llmResponse),
      ...this.buildPublishReRoutePart(llmResponse),
      ...this.buildPublishJudgePart(llmResponse),
    });
    // Token deduction is NOT done here. It happens universally at the
    // ChatExecutionManager.callProvider chokepoint, so EVERY mode (chat,
    // compare per-model, judge critic/judge/revision, consensus, escalation,
    // repair, verify, best-of-n, cost-ensemble, role-pack, pipeline, decompose)
    // consumes the user's daily quota — not only normal chat. This method only
    // publishes the MESSAGE_COMPLETED event for the audit ledger + memory.
  }

  private buildPublishOutcomePart(
    outcomeOverrides: MessageCompletedOutcomeOverrides | undefined,
  ): Record<string, unknown> {
    return {
      executionSuccess: outcomeOverrides?.executionSuccess ?? true,
      finalStatus: outcomeOverrides?.finalStatus ?? 'completed',
    };
  }

  // Feature 2 — usage attribution: tag the completed message with the call
  // context and whether the token counts were estimated / native / mixed.
  private buildPublishTokenPart(llmResponse: LlmResponse): Record<string, unknown> {
    const clientSurface = currentClientKind();
    return {
      ...(clientSurface === undefined ? {} : { clientSurface }),
      tokenContext: llmResponse.tokenContext ?? TokenLedgerContext.CHAT,
      ...(llmResponse.tokenEstimated === undefined
        ? {}
        : { tokenEstimated: llmResponse.tokenEstimated }),
      ...(llmResponse.tokenSource === undefined ? {} : { tokenSource: llmResponse.tokenSource }),
    };
  }

  /**
   * The turn's text, or none of it under zero retention (F055): memory-service
   * extracts — and keeps — memories from these two fields, and skips a
   * completion without them. Every usage field is published either way.
   */
  private buildPublishContentPart(
    payload: MessageRoutedData,
    assistantMessage: ChatMessage,
    lastUserMessage: ChatMessage | undefined,
  ): Record<string, unknown> {
    return payload.zeroRetention === true
      ? { zeroRetention: true }
      : {
          content: assistantMessage.content,
          // A save turn (ADR-134) was saved on purpose; letting extraction re-mine
          // the same words would file a duplicate suggestion of what was just saved.
          userContent: hasContextSave(assistantMessage) ? undefined : lastUserMessage?.content,
        };
  }

  private buildPublishReRoutePart(llmResponse: LlmResponse): Record<string, unknown> {
    return !llmResponse.reRouted
      ? {}
      : {
          reRouted: true,
          originalProvider: llmResponse.originalProvider,
          originalModel: llmResponse.originalModel,
          reRouteAttempts: llmResponse.reRouteAttempts,
        };
  }

  private buildPublishJudgePart(llmResponse: LlmResponse): Record<string, unknown> {
    const judge = llmResponse.judgeRefereeMetadata;
    return judge === undefined
      ? {}
      : {
          judgeDecision: judge.judgeDecision,
          criticModel: judge.criticModel,
          judgeModel: judge.judgeModel,
          criticScore: judge.criticScore,
          judgeConfidence: judge.judgeConfidence,
        };
  }

  private async getThreadForMessage(threadId: string, userId: string): Promise<ChatThread> {
    const thread = await this.chatThreadsRepository.findById(threadId);
    if (!thread) {
      throw new EntityNotFoundException('ChatThread', threadId);
    }
    this.validateOwnership(thread, userId);
    return thread;
  }

  private resolveRoutingParams(dto: CreateMessageDto, thread: ChatThread): ResolvedMessageRouting {
    const inheritedMode = dto.routingMode ?? thread.routingMode;

    if (inheritedMode !== RoutingMode.MANUAL_MODEL) {
      return {
        effectiveRoutingMode: inheritedMode,
        forcedProvider: undefined,
        forcedModel: undefined,
      };
    }

    // MANUAL_MODEL only honors EXPLICIT user intent: the DTO selection for
    // this message, or the thread's preferredProvider/Model (an explicit
    // per-thread choice). lastProvider/lastModel is NOT user intent — it is
    // just whatever was used most recently, often a stale specialty model
    // (e.g. medgemma1.5) that doesn't match the next prompt. If neither
    // explicit source is set, downgrade to AUTO so the router decides.
    const forcedProvider = dto.provider ?? thread.preferredProvider ?? undefined;
    const forcedModel = dto.model ?? thread.preferredModel ?? undefined;

    if (forcedProvider === undefined && forcedModel === undefined) {
      this.logger.warn(
        `resolveRoutingParams: thread ${thread.id} requested MANUAL_MODEL but has no DTO/preferred selection — downgrading to AUTO (lastProvider/lastModel intentionally ignored)`,
      );
      return {
        effectiveRoutingMode: RoutingMode.AUTO,
        forcedProvider: undefined,
        forcedModel: undefined,
      };
    }

    return {
      effectiveRoutingMode: RoutingMode.MANUAL_MODEL,
      forcedProvider,
      forcedModel,
    };
  }

  /**
   * Resolves each quote's source against THIS thread and records its role.
   * An id from another conversation — or one that no longer exists — is a 404,
   * never a silent drop: the user asked about that text, and answering as if
   * they had not would be worse than saying the source is gone.
   */
  private async resolveQuotes(
    threadId: string,
    quotes: MessageQuoteInput[] | undefined,
  ): Promise<MessageQuote[] | undefined> {
    if (quotes === undefined || quotes.length === 0) return undefined;
    const found = await this.chatMessagesRepository.findQuotableInThread(
      threadId,
      quotes.map((quote) => quote.sourceMessageId),
    );
    const roles = new Map(found.map((row) => [row.id, row.role]));
    const missing = quotes.find((quote) => !roles.has(quote.sourceMessageId));
    if (missing !== undefined) {
      throw new BusinessException(
        'The quoted message is no longer in this conversation',
        'QUOTE_SOURCE_NOT_FOUND',
        HttpStatus.NOT_FOUND,
      );
    }
    this.logger.debug(`resolveQuotes: thread=${threadId} quotes=${String(quotes.length)}`);
    return quotes.map((quote) => ({
      sourceMessageId: quote.sourceMessageId,
      sourceRole: roles.get(quote.sourceMessageId) ?? 'USER',
      text: quote.text,
    }));
  }

  private buildMessageMetadata(
    dto: CreateMessageDto,
    researchRun: ResearchRunResponse | null,
    quotes?: MessageQuote[],
  ): UserMessageMetadata | undefined {
    return buildUserMessageMetadata(dto, researchRun, quotes);
  }

  private logMessageCreated(userId: string, threadId: string, messageId: string): void {
    this.structuredLogger.logAction({
      level: LogLevel.INFO,
      message: `User message created in thread ${threadId}`,
      action: 'message_created',
      service: ChatMessagesService.name,
      userId,
      threadId,
      messageId,
    });
  }

  private publishMessageCreated(
    message: ChatMessage,
    userId: string,
    routingMode: RoutingMode,
    forcedProvider: string | undefined,
    forcedModel: string | undefined,
    allowedModels: string[],
    modelAccessMode: string | undefined,
    allowedCostClasses: string[],
    freeModelPriceCap: number | null,
    modality: AttachmentModalityFields & { previousTurnKind?: PreviousTurnKind },
  ): void {
    void this.rabbitMQService.publish(EventPattern.MESSAGE_CREATED, {
      messageId: message.id,
      threadId: message.threadId,
      userId,
      // routing-service drops a message.created with empty content, so an
      // attachment-only send would never be routed. The stored row stays empty.
      content: resolveRoutingContent(message.content, message.metadata),
      routingMode,
      forcedProvider,
      forcedModel,
      // Phase C: plan-allowed "provider/model" keys for AUTO-mode router gating.
      // Empty means "everything" only when modelAccessMode is ALLOW_ALL; for any
      // other plan an empty list grants nothing, so the mode has to travel too.
      allowedModels,
      modelAccessMode,
      allowedCostClasses,
      // ADR-162: the dearest model (output price, micro-USD per million tokens) the plan's free
      // requests cover. null = no limit. The router leaves dearer models out of AUTO.
      freeModelPriceCap,
      ...modality,
      timestamp: new Date().toISOString(),
    });
  }

  /**
   * The attachment half of `message.created` (multimodal batch 8): real mime
   * types, the inputs they need, and which of those chat-service can turn into
   * text. Never throws and never blocks longer than one bounded lookup; an
   * unreadable attachment is left out.
   */
  private async resolveAttachmentModality(
    userId: string,
    fileIds: readonly string[] | undefined,
    helperVisionOnPlan: () => Promise<boolean>,
  ): Promise<AttachmentModalityFields> {
    if (this.attachmentInfo === undefined || fileIds === undefined || fileIds.length === 0) {
      return {};
    }
    const mimeTypes = await this.attachmentInfo.mimeTypes(fileIds, userId);
    // Only an attached image makes the plan matter; an outage reads as "no".
    const needsPlan = mimeTypes.some((mime) => mime.toLowerCase().startsWith(IMAGE_MIME_PREFIX));
    const onPlan = needsPlan ? await helperVisionOnPlan().catch(() => false) : false;
    return attachmentModalityFields(mimeTypes, onPlan);
  }

  /** The same fields for a re-run turn, whose plan was not resolved on this path. */
  private async resolveRerunAttachmentModality(
    userId: string,
    message: ChatMessage,
  ): Promise<AttachmentModalityFields> {
    // No attachments → resolveAttachmentModality returns {} without a lookup.
    return this.resolveAttachmentModality(
      userId,
      this.extractFileIdsFromMessages([message]),
      async () => this.accessControlService.hasPlanFeatureFor(userId, HELPER_VISION_PLAN_FEATURE),
    );
  }

  /** A short digest of the attachments' derived text for the research planner. */
  /** The whole recent chat and the user's memories for the research plan; a failed read only narrows it. */
  private async researchConversation(
    userId: string,
    threadId: string,
    intent: string,
  ): Promise<ResearchConversationContext> {
    try {
      const recent = await this.chatMessagesRepository.findRecentByThreadId(
        threadId,
        RESEARCH_CONVERSATION_MAX_MESSAGES + 1,
      );
      const memories = await this.researchMemories(userId, threadId, intent);
      return {
        conversation: buildResearchConversation(recent, intent, memories),
        knownAddresses: conversationProvenance(recent),
      };
    } catch (error) {
      this.logger.warn(
        `research: conversation unavailable for ${threadId} - ${(error as Error).message}`,
      );
      return { conversation: '', knownAddresses: { typedTexts: [], readUrls: [] } };
    }
  }

  /** Saved memories, unless this chat has memory switched off; never a reason to fail research. */
  private async researchMemories(
    userId: string,
    threadId: string,
    intent: string,
  ): Promise<string[]> {
    try {
      const thread = await this.chatThreadsRepository.findById(threadId);
      return thread?.useMemory === false
        ? []
        : await this.contextAssemblyManager.memoriesForPlanning(userId, intent, threadId);
    } catch (error) {
      this.logger.warn(
        `research: memories unavailable for ${threadId} - ${(error as Error).message}`,
      );
      return [];
    }
  }

  private async attachmentDigest(
    userId: string,
    fileIds: readonly string[] | undefined,
  ): Promise<string> {
    const info = this.attachmentInfo;
    return info === undefined || fileIds === undefined || fileIds.length === 0
      ? ''
      : buildAttachmentDigest(
          await info.textOnly(fileIds, userId),
          (fileId) => this.derivedDescriptions?.get(userId, fileId)?.text,
        );
  }

  private validateOwnership(thread: ChatThread, userId: string): void {
    if (thread.userId !== userId) {
      throw new BusinessException(
        'You do not have access to this thread',
        'FORBIDDEN_THREAD_ACCESS',
        HttpStatus.FORBIDDEN,
      );
    }
  }

  private extractLatestUserText(messages: ChatMessage[]): string | null {
    const lastUser = [...messages].reverse().find((m) => m.role === 'USER');
    return lastUser ? lastUser.content.toLowerCase().trim() : null;
  }

  private matchesFollowUp(lower: string, prefixes: ReadonlyArray<string>): boolean {
    return isFollowUpPhrase(lower, prefixes);
  }

  private detectImageFollowUp(
    payload: MessageRoutedData,
    thread: ChatThread | null,
    messages: ChatMessage[],
  ): MessageRoutedData {
    const lastProvider = this.extractImageFollowUpTarget(payload, thread, messages);
    if (lastProvider === null) {
      return payload;
    }
    const lower = this.extractLatestUserText(messages) ?? '';
    const hasImageMsg = messages.some((m) => {
      const meta = m.metadata as Record<string, unknown> | null;
      return meta?.['type'] === 'image_generation';
    });
    this.logger.log(
      `Context follow-up detected: "${lower}" → re-routing to ${lastProvider}/${thread?.lastModel ?? 'default'}`,
    );
    return {
      ...payload,
      selectedProvider: lastProvider,
      selectedModel: thread?.lastModel ?? payload.selectedModel,
      routingMode: payload.routingMode,
      fallbackProvider: hasImageMsg ? undefined : payload.fallbackProvider,
      fallbackModel: hasImageMsg ? undefined : payload.fallbackModel,
    };
  }

  private extractImageFollowUpTarget(
    payload: MessageRoutedData,
    thread: ChatThread | null,
    messages: ChatMessage[],
  ): string | null {
    if (payload.routingMode !== 'AUTO') return null;
    if (payload.selectedProvider.startsWith('IMAGE_')) return null;
    const lastProvider = thread?.lastProvider;
    if (!lastProvider?.startsWith('IMAGE_')) return null;
    // A MODEL intent decides in any language (ADR-218): "Keep it cat as it is" read as
    // TEXT stays a chat answer; an image intent needs no follow-up prefix word.
    const intent = authoritativeTurnIntent(payload.turnIntent);
    if (intent !== undefined) return IMAGE_TURN_INTENTS.has(intent.kind) ? lastProvider : null;
    const lower = this.extractLatestUserText(messages);
    return lower === null || !this.matchesFollowUp(lower, IMAGE_FOLLOW_UP_PREFIXES)
      ? null
      : lastProvider;
  }

  /**
   * Redirects a chat-connector image-output model (`models/gemini-3-pro-image`
   * under GEMINI, `grok-imagine-image` under GROK, `chatgpt-image-latest` under
   * OPENAI) to the `IMAGE_*` capability that actually generates a picture.
   *
   * The connector catalog has no model kind for "this is an image model" (see
   * `IMAGE_OUTPUT_MODEL_PATTERNS_BY_CONNECTOR` in `@claw/shared-utilities`), so the composer offers these
   * under their ordinary chat connector and a manual pick reached
   * `/chat/completions`, which every provider refuses for an image model —
   * xAI answers `"grok-imagine-image is an image model and is therefore not
   * available on this endpoint"`; Gemini and OpenAI answer with a completion
   * that contains no picture, which chat-service could not distinguish from a
   * slow response and reported as "Every available AI provider failed to
   * respond".
   *
   * Applied before every other follow-up override so a redirected AUTO
   * follow-up or file-generation check sees the real IMAGE_* provider.
   */
  private detectImageOutputModel(payload: MessageRoutedData): MessageRoutedData {
    const target = resolveImageCapabilityProvider(payload.selectedProvider, payload.selectedModel);
    if (target === undefined) {
      return payload;
    }
    this.logger.log(
      `Image-output model detected: ${payload.selectedProvider}/${payload.selectedModel} → ${target}`,
    );
    return { ...payload, selectedProvider: target };
  }

  /**
   * A manually picked Veo or Grok Imagine Video model is a video-OUTPUT model that
   * the catalog lists as an ordinary CHAT model, so a pick reached `/chat/completions`:
   * Gemini answered 404 and xAI 400 (ADR-137). Redirect it to its `VIDEO_*` provider.
   */
  private detectVideoOutputModel(payload: MessageRoutedData): MessageRoutedData {
    const target = resolveVideoCapabilityProvider(payload.selectedProvider, payload.selectedModel);
    if (target === undefined) {
      return payload;
    }
    this.logger.log(
      `Video-output model detected: ${payload.selectedProvider}/${payload.selectedModel} → ${target}`,
    );
    return { ...payload, selectedProvider: target };
  }

  /**
   * "Can you generate a video about ..." in AUTO mode goes to video generation. Only
   * AUTO: a user who picked a chat model asked THAT model, and a message that merely
   * talks about video (a call, an editor, "summarise this video") never matches the
   * classifier. The cheapest capable provider leads and a failure falls through to
   * the next inside image-service.
   */
  private async detectVideoRequest(
    payload: MessageRoutedData,
    messages: ChatMessage[],
    userId: string | undefined,
  ): Promise<MessageRoutedData> {
    if (
      payload.routingMode !== 'AUTO' ||
      payload.selectedProvider.startsWith(VIDEO_PROVIDER_PREFIX)
    ) {
      return payload;
    }
    if (!(await this.turnAsksForVideo(payload, messages, userId))) {
      return payload;
    }
    const provider = VIDEO_AUTO_PROVIDER_ORDER.at(0);
    const model = provider === undefined ? undefined : VIDEO_AUTO_MODEL_BY_PROVIDER.get(provider);
    if (provider === undefined || model === undefined) {
      return payload;
    }
    this.logger.log(`Video request detected in AUTO → ${provider}/${model}`);
    return { ...payload, selectedProvider: provider, selectedModel: model };
  }

  /** A MODEL intent decides (ADR-218); without one, the keyword classifier over the text. */
  private async turnAsksForVideo(
    payload: MessageRoutedData,
    messages: ChatMessage[],
    userId: string | undefined,
  ): Promise<boolean> {
    const intent = authoritativeTurnIntent(payload.turnIntent);
    if (intent !== undefined) return intent.kind === 'VIDEO';
    const text = this.extractLatestUserText(messages);
    return text !== null && (await this.asksForVideo(text, messages, userId));
  }

  /**
   * A video request, or "animate this" with an image attached (image-to-video, the
   * image is the first frame). The attachment lookup only runs when the words alone
   * did not already ask for a video, so an ordinary video request costs no extra call.
   */
  private async asksForVideo(
    text: string,
    messages: ChatMessage[],
    userId: string | undefined,
  ): Promise<boolean> {
    if (classifyVideoIntent(text)) {
      return true;
    }
    const turn = this.latestAttachmentTurn(messages);
    if (turn === null || userId === undefined) {
      return false;
    }
    const mimeTypes = await this.attachmentMimeTypesOf(userId, turn.fileIds);
    return classifyVideoIntent(text, hasAttachedImageMime(mimeTypes));
  }

  private detectFileGenerationFollowUp(
    payload: MessageRoutedData,
    _thread: ChatThread | null,
    messages: ChatMessage[],
  ): MessageRoutedData {
    if (payload.routingMode !== 'AUTO' && payload.routingMode !== 'MANUAL_MODEL') return payload;
    if (payload.selectedProvider === 'FILE_GENERATION') return payload;
    const lastAssistant = [...messages].reverse().find((m) => m.role === 'ASSISTANT');
    const meta = lastAssistant?.metadata as Record<string, unknown> | null;
    if (meta?.['type'] !== 'file_generation') return payload;
    const lower = this.extractLatestUserText(messages);
    if (!this.isFileFollowUp(payload, lower)) return payload;
    this.logger.log(
      `File generation follow-up detected: "${lower}" → re-routing to FILE_GENERATION`,
    );
    return rerouteFileFollowUp(payload);
  }

  /**
   * A MODEL intent decides (ADR-218): "don't generate file, just answer me" read as TEXT
   * stays a chat answer even though it starts with a follow-up word; a FILE intent needs
   * no prefix word in any language. Without one, the follow-up prefix list.
   */
  private isFileFollowUp(payload: MessageRoutedData, lower: string | null): boolean {
    const intent = authoritativeTurnIntent(payload.turnIntent);
    return intent === undefined
      ? lower !== null && this.matchesFollowUp(lower, FILE_FOLLOW_UP_PREFIXES)
      : intent.kind === 'FILE';
  }

  /**
   * Safety net for an EDIT of an attached image that routing did not already
   * send to an image provider (pack §10/§88). The decision is the shared
   * deterministic `classifyImageIntent` over the attachments' REAL mime types
   * — "remove the background" / "make it blue" with an image is EDIT, "what is
   * this?" stays vision Q&A, and a PDF never becomes an image job. The target
   * is the first edit-capable provider in the shared capability table, never
   * a hard-coded name. Replaces the old `IMAGE_INTENT_PHRASES` substring list
   * (which also fired on "make this shorter" with a PDF attached).
   */
  private async detectImageFromAttachment(
    payload: MessageRoutedData,
    messages: ChatMessage[],
    userId: string | undefined,
  ): Promise<MessageRoutedData> {
    if (userId === undefined) return payload;
    if (this.neverBecomesImageEdit(payload)) return payload;
    const turn = this.latestAttachmentTurn(messages);
    if (turn === null) return payload;
    if (keepsRoutedImageProvider(payload.selectedProvider, turn.hasMask)) return payload;
    // A MODEL intent other than an image one is a question about the picture (ADR-218).
    const turnIntent = authoritativeTurnIntent(payload.turnIntent);
    if (turnIntent !== undefined && !IMAGE_TURN_INTENTS.has(turnIntent.kind)) return payload;
    const mimeTypes = await this.attachmentMimeTypesOf(userId, turn.fileIds);
    const intent = this.attachmentImageIntent(turnIntent?.kind, turn.text, mimeTypes);
    // A drawn mask needs a provider that can apply one (Gemini/SD cannot).
    const editor = selectImageEditor(turn.hasMask);
    if (intent !== MultimodalImageIntent.EDIT || editor === undefined) return payload;
    this.logger.log(
      `Image edit of an attachment: ${String(turn.fileIds.length)} files → ${editor.provider}/${editor.editModel}`,
    );
    return { ...payload, selectedProvider: editor.provider, selectedModel: editor.editModel };
  }

  /**
   * On a local-only or privacy-first message: the editors are cloud models, and a generation provider passes the
   * local-only chokepoint. A video model with an image attached is image-to-video, never an image edit.
   */
  private neverBecomesImageEdit(payload: MessageRoutedData): boolean {
    return (
      isLocalOnlyMode(payload.routingMode) ||
      payload.selectedProvider.startsWith(VIDEO_PROVIDER_PREFIX)
    );
  }

  /** A MODEL IMAGE_EDIT intent over a real image is an edit; otherwise the shared classifier. */
  private attachmentImageIntent(
    kind: TurnIntentKind | undefined,
    text: string,
    mimeTypes: string[],
  ): MultimodalImageIntent {
    const hasImage = hasAttachedImageMime(mimeTypes);
    return kind === 'IMAGE_EDIT' && hasImage
      ? MultimodalImageIntent.EDIT
      : classifyImageIntent(text, hasImage);
  }

  /** The latest user turn's text and attachments, or null when it has none. */
  private latestAttachmentTurn(messages: ChatMessage[]): AttachmentTurn | null {
    const lastUser = [...messages].reverse().find((m) => m.role === 'USER');
    const meta = lastUser?.metadata as UserMessageMetadata | null | undefined;
    const fileIds = Array.isArray(meta?.fileIds) ? meta.fileIds : [];
    return lastUser === undefined || fileIds.length === 0
      ? null
      : {
          text: meta?.clientIntent ?? lastUser.content,
          fileIds,
          hasMask: readMaskFileId(meta) !== undefined,
        };
  }

  /** The attachments' mime types; an outage reads as "no image" (never an image job by guess). */
  private async attachmentMimeTypesOf(userId: string, fileIds: string[]): Promise<string[]> {
    return this.attachmentInfo === undefined
      ? []
      : this.attachmentInfo.mimeTypes(fileIds, userId).catch(() => []);
  }
}
