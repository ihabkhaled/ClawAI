import { Module } from '@nestjs/common';
import { TunableSettingsModule } from '../tunable-settings/tunable-settings.module';
import { ChatMessagesController } from './controllers/chat-messages.controller';
import { ModelAccessController } from './controllers/model-access.controller';
import { ChatStreamController } from './controllers/chat-stream.controller';
import { ChatInternalController } from './controllers/chat-internal.controller';
import { ChatMessagesService } from './services/chat-messages.service';
import { PluginConnectClient } from './clients/plugin-connect.client';
import { PluginConnectPort } from './clients/plugin-connect.port';
import { PluginConsentClient } from './clients/plugin-consent.client';
import { PluginConsentPort } from './clients/plugin-consent.port';
import { PluginInvokeClient } from './clients/plugin-invoke.client';
import { PluginInvokePort } from './clients/plugin-invoke.port';
import { MediaCatalogManager } from './managers/media-catalog.manager';
import { MediaFinalStepManager } from './managers/media-final-step.manager';
import { MediaToolLoopManager } from './managers/media-tool-loop.manager';
import { PlatformConnectManager } from './managers/platform-connect.manager';
import { PlatformFirstManager } from './managers/platform-first.manager';
import { PlatformNeedManager } from './managers/platform-need.manager';
import { PlatformPauseLimiter } from './managers/platform-pause-limiter.manager';
import { PluginToolLoopManager } from './managers/plugin-tool-loop.manager';
import { AnswerRepairManager } from './managers/answer-repair.manager';
import { BestOfNManager } from './managers/best-of-n.manager';
import { TaskDecompositionManager } from './managers/task-decomposition.manager';
import { ChatExecutionManager } from './managers/chat-execution.manager';
import { GeminiFilesApiManager } from './managers/gemini-files-api.manager';
import { ConsensusExecutionManager } from './managers/consensus-execution.manager';
import { HarnessCouncilService } from './services/harness-council.service';
import { ResearchGateService } from './services/research-gate.service';
import { ArchiveOperationClient } from './clients/archive-operation.client';
import { ArchiveTurnManager } from './managers/archive-turn.manager';
import { FileRenderClient } from './clients/file-render.client';
import { GeneratedAssetClient } from './clients/generated-asset.client';
import { LinkFileClient } from './clients/link-file.client';
import { LinkFileTurnManager } from './managers/link-file-turn.manager';
import { SurfaceFileTurnManager } from './managers/surface-file-turn.manager';
import { NarrationService } from './services/narration.service';
import { ResearchOrchestratorManager } from './managers/research-orchestrator.manager';
import { SearchContinuationManager } from './managers/search-continuation.manager';
import { LongInputReaderManager } from './managers/long-input-reader.manager';
import { LongOutputManager } from './managers/long-output.manager';
import { SurfaceLongIoManager } from './managers/surface-long-io.manager';
import { SurfacePromisedSearchManager } from './managers/surface-promised-search.manager';
import { ContextAssemblyManager } from './managers/context-assembly.manager';
import { MediaLinkClient } from './clients/media-link.client';
import { PlatformContentClient } from './clients/platform-content.client';
import { MediaLinkManager } from './managers/media-link.manager';
import { SaveToContextManager } from './managers/save-to-context.manager';
import { ContextSaveOrchestratorManager } from './managers/context-save-orchestrator.manager';
import { ContextSaveClient } from './clients/context-save.client';
import { ContextSaveChoiceService } from './services/context-save-choice.service';
import { ContextSaveProposalService } from './services/context-save-proposal.service';
import { MessageSaveToContextService } from './services/message-save-to-context.service';
import { ReplyChoiceController } from './controllers/reply-choice.controller';
import { AnswerPicturesController } from './controllers/answer-pictures.controller';
import { WebPictureClient } from './clients/web-picture.client';
import { AnswerPicturesManager } from './managers/answer-pictures.manager';
import { PictureCheckManager } from './managers/picture-check.manager';
import { AnswerPicturesRepository } from './repositories/answer-pictures.repository';
import { AnswerPicturesService } from './services/answer-pictures.service';
import { ReplyChoiceRepository } from './repositories/reply-choice.repository';
import { ReplyChoiceService } from './services/reply-choice.service';
import { ContextSaveController } from './controllers/context-save.controller';
import { ModelContextWindowClient } from './clients/model-context-window.client';
import { ModelCapabilityClient } from './clients/model-capability.client';
import { PromptCachePolicyService } from './services/prompt-cache-policy.service';
import { ModelOutputLimitClient } from './clients/model-output-limit.client';
import { ModelUnavailableClient } from './clients/model-unavailable.client';
import { AttachmentDeliveryManager } from './managers/attachment-delivery.manager';
import { VisionHelperManager } from './managers/vision-helper.manager';
import { DerivedImageDescriptionStore } from './services/derived-image-description-store.service';
import { VisionHelperCandidatesClient } from './clients/vision-helper-candidates.client';
import { VideoFramesClient } from './clients/video-frames.client';
import { VideoDeliveryManager } from './managers/video-delivery.manager';
import { ChatSpeechController } from './controllers/chat-speech.controller';
import { MessageSpeechService } from './services/message-speech.service';
import { SpeechSynthesisManager } from './managers/speech-synthesis.manager';
import { SpeechJobManager } from './managers/speech-job.manager';
import { SpeechJobCancelStore } from './repositories/speech-job-cancel.store';
import { ProviderBreakerStore } from './repositories/provider-breaker.store';
import { ProviderCircuitBreakerManager } from './managers/provider-circuit-breaker.manager';
import { ProviderBreakerAdminService } from './services/provider-breaker-admin.service';
import { GenerationConcurrencyService } from './services/generation-concurrency.service';
import { ProviderBreakerAdminController } from './controllers/provider-breaker-admin.controller';
import { SpeechJobLockStore } from './repositories/speech-job-lock.store';
import { MediaLinkClaimStore } from './repositories/media-link-claim.store';
import { SpeechChainClient } from './clients/speech-chain.client';
import { TtsVoiceCandidatesClient } from './clients/tts-voice-candidates.client';
import { SpeechConnectorClient } from './clients/speech-connector.client';
import { SpeechPreferencesClient } from './clients/speech-preferences.client';
import { SpeechProviderClient } from './clients/speech-provider.client';
import { SpeechFileStoreClient } from './clients/speech-file-store.client';
import { ImageGenerationLinkClient } from './clients/image-generation-link.client';
import { VideoGenerationManager } from './managers/video-generation.manager';
import { VideoProjectDispatchManager } from './managers/video-project-dispatch.manager';
import { VideoStoryRefundManager } from './managers/video-story-refund.manager';
import { VideoStoryRefundRepository } from './repositories/video-story-refund.repository';
import { AttachmentInfoClient } from './clients/attachment-info.client';
import { ChatContextGatewayManager } from './managers/chat-context-gateway.manager';
import { ModeExecutionGatewayManager } from './managers/mode-execution-gateway.manager';
import { ContextComposerManager } from './managers/context-composer.manager';
import { CrossThreadRetrievalManager } from './managers/cross-thread-retrieval.manager';
import { CrossThreadRetrievalRepository } from './repositories/cross-thread-retrieval.repository';
import { EscalationChainManager } from './managers/escalation-chain.manager';
import { FallbackExecutorManager } from './managers/fallback-executor.manager';
import { ParallelExecutionManager } from './managers/parallel-execution.manager';
import { CompareJudgeManager } from './managers/compare-judge.manager';
import { ResearchEnricherManager } from './managers/research-enricher.manager';
import { QualityCheckManager } from './managers/quality-check.manager';
import { JudgeRefereeManager } from './managers/judge-referee.manager';
import { VerifierManager } from './managers/verifier.manager';
import { PipelineManager } from './managers/pipeline.manager';
import { InterruptedRunManager } from './managers/interrupted-run.manager';
import { TurnShutdownManager } from './managers/turn-shutdown.manager';
import { BackgroundRunRepository } from './repositories/background-run.repository';
import { TurnChargeRepository } from './repositories/turn-charge.repository';
import { TurnRunStore } from './repositories/turn-run.store';
import { CostEnsembleManager } from './managers/cost-ensemble.manager';
import { RolePackManager } from './managers/role-pack.manager';
import { SearchFirstManager } from './managers/search-first.manager';
import { ChatStreamBusService } from './services/chat-stream-bus.service';
import { ChatStreamService } from './services/chat-stream.service';
import { RouterTraceStreamService } from './services/router-trace-stream.service';
import { ResearchProgressBridgeService } from './services/research-progress-bridge.service';
import { StreamCancellationService } from './services/stream-cancellation.service';
import { StreamControlService } from './services/stream-control.service';
import { ProviderStreamExecutor } from './managers/provider-stream-executor.manager';
import { ModelAuthorizationMetricsService } from './services/model-authorization-metrics.service';
import { AccessControlService } from './services/access-control.service';
import { AdvancedModuleModelSelectionService } from './services/advanced-module-model-selection.service';
import { LocalModelSelectionService } from './services/local-model-selection.service';
import { ChatMessagesRepository } from './repositories/chat-messages.repository';
import { FileDeliveryRecordRepository } from './repositories/file-delivery-record.repository';
import { FileDeliveryRecordService } from './services/file-delivery-record.service';
import { EffortOptionsService } from './services/effort-options.service';
import { ChatThreadsRepository } from '../chat-threads/repositories/chat-threads.repository';
import { ContextReceiptsModule } from '../context-receipts/context-receipts.module';
import { RuntimeV2RunController } from './controllers/runtime-v2-run.controller';
import { RuntimeV2Store } from './repositories/runtime-v2.store';
import { ZeroRetentionMarkerStore } from './repositories/zero-retention-marker.store';
import { TurnClientStore } from './repositories/turn-client.store';
import { PastedLinkAbuseService } from './services/pasted-link-abuse.service';
import { ZeroRetentionRepository } from './repositories/zero-retention.repository';
import { ZeroRetentionRunStore } from './repositories/zero-retention-run.store';
import { ZeroRetentionService } from './services/zero-retention.service';
import { ZeroRetentionPreviewService } from './services/zero-retention-preview.service';
import { RuntimeV2AccessService } from './services/runtime-v2-access.service';
import { RuntimeV2RunService } from './services/runtime-v2-run.service';
import { RuntimeV2StreamService } from './services/runtime-v2-stream.service';
import { RuntimeV2CommandController } from './controllers/runtime-v2-command.controller';
import { RuntimeV2CommandService } from './services/runtime-v2-command.service';
import { RuntimeV2RunStopService } from './services/runtime-v2-run-stop.service';
import { RuntimeV2InputLimitService } from './services/runtime-v2-input-limit.service';
import { RuntimeV2ToolLaneService } from './services/runtime-v2-tool-lane.service';
import { RuntimeV2LoopManager } from './managers/runtime-v2-loop.manager';
import { RuntimeV2RequestHelperManager } from './managers/runtime-v2-request-helper.manager';
import { RuntimeV2OutsideReadingManager } from './managers/runtime-v2-outside-reading.manager';
import { RuntimeV2ResearchManager } from './managers/runtime-v2-research.manager';
import { RuntimeV2ChatTurnManager } from './managers/runtime-v2-chat-turn.manager';
import { RUNTIME_V2_RESEARCH_RUNNER } from './constants/runtime-v2-research.constants';
import { RuntimeV2ToolCatalogController } from './controllers/runtime-v2-tool-catalog.controller';
import { RuntimeV2ToolCatalogService } from './services/runtime-v2-tool-catalog.service';
import { RuntimeV2StepUsageStore } from './repositories/runtime-v2-step-usage.store';
import { RuntimeV2ToolCatalogStore } from './repositories/runtime-v2-tool-catalog.store';
import { RuntimeV2ThreadActivityController } from './controllers/runtime-v2-thread-activity.controller';
import { RuntimeV2ThreadActivityService } from './services/runtime-v2-thread-activity.service';

import { DeepResearchController } from './controllers/deep-research.controller';
import { DeepResearchSurfaceController } from './controllers/deep-research-surface.controller';
import { DeepResearchClient } from './clients/deep-research.client';
import { DeepResearchFundingClient } from './clients/deep-research-funding.client';
import { DeepResearchFallbackModelClient } from './clients/deep-research-fallback-model.client';
import { DeepResearchWalletClient } from './clients/deep-research-wallet.client';
import { DeepResearchModelRunnerManager } from './managers/deep-research-model-runner.manager';
import { DeepResearchPreflightManager } from './managers/deep-research-preflight.manager';
import { ModelSpeedManager } from './managers/model-speed.manager';
import { DeepResearchReportFundingManager } from './managers/deep-research-report-funding.manager';
import { DeepResearchReportWriterManager } from './managers/deep-research-report-writer.manager';
import { DeepResearchSecondReviewManager } from './managers/deep-research-second-review.manager';
import { DeepResearchStartManager } from './managers/deep-research-start.manager';
import { DeepResearchSurfacePreflightManager } from './managers/deep-research-surface-preflight.manager';
import { DeepResearchSurfaceRunManager } from './managers/deep-research-surface-run.manager';
import { DeepResearchSurfaceStartManager } from './managers/deep-research-surface-start.manager';
import { DeepResearchFollowUpManager } from './managers/deep-research-follow-up.manager';
import { DeepResearchChatService } from './services/deep-research-chat.service';
import { DeepResearchThreadSeedService } from './services/deep-research-thread-seed.service';
import { DeepResearchReportConsumer } from './services/deep-research-report.consumer';
import { FileLibraryClient } from '../file-turn/clients/file-library.client';
import { FileTransformClient } from '../file-turn/clients/file-transform.client';
import { PlatformMediaClient } from '../file-turn/clients/platform-media.client';
import { RenderedFileClient } from '../file-turn/clients/rendered-file.client';
import { TurnIntentClient } from '../file-turn/clients/turn-intent.client';
import { FileTurnController } from '../file-turn/controllers/file-turn.controller';
import { FileChainManager } from '../file-turn/managers/file-chain.manager';
import { FileDispatchManager } from '../file-turn/managers/file-dispatch.manager';
import { FileLibraryManager } from '../file-turn/managers/file-library.manager';
import { FileMakerManager } from '../file-turn/managers/file-maker.manager';
import { FileRefsManager } from '../file-turn/managers/file-refs.manager';
import { FileHelperModelManager } from '../file-turn/managers/file-helper-model.manager';
import { FileTurnManager } from '../file-turn/managers/file-turn.manager';
import { OfficeEditPlanManager } from '../file-turn/managers/office-edit-plan.manager';
import { PlatformFileManager } from '../file-turn/managers/platform-file.manager';
import { FileDeleteTokenStore } from '../file-turn/repositories/file-delete-token.store';
import { FileDeleteAnswerService } from '../file-turn/services/file-delete-answer.service';

@Module({
  imports: [ContextReceiptsModule, TunableSettingsModule],
  controllers: [
    ContextSaveController,
    ReplyChoiceController,
    AnswerPicturesController,
    ChatMessagesController,
    ModelAccessController,
    ChatStreamController,
    ChatInternalController,
    ChatSpeechController,
    ProviderBreakerAdminController,
    RuntimeV2RunController,
    RuntimeV2CommandController,
    RuntimeV2ToolCatalogController,
    RuntimeV2ThreadActivityController,
    DeepResearchController,
    DeepResearchSurfaceController,
    FileTurnController,
  ],
  providers: [
    // Deep research in chat (ADR-307): start, model check, report writer and its event consumer.
    DeepResearchClient,
    DeepResearchFundingClient,
    DeepResearchReportFundingManager,
    DeepResearchFallbackModelClient,
    DeepResearchWalletClient,
    DeepResearchModelRunnerManager,
    DeepResearchPreflightManager,
    ModelSpeedManager,
    DeepResearchReportWriterManager,
    DeepResearchSecondReviewManager,
    DeepResearchStartManager,
    DeepResearchSurfaceStartManager,
    DeepResearchSurfacePreflightManager,
    DeepResearchSurfaceRunManager,
    DeepResearchFollowUpManager,
    DeepResearchChatService,
    DeepResearchThreadSeedService,
    DeepResearchReportConsumer,
    HarnessCouncilService,
    ResearchGateService,
    // @mentioned plugin tools (rule 59): the loop is reached from the callProvider chokepoint;
    // the port is plugin-service's `/internal/plugins/*` routes.
    PluginToolLoopManager,
    PlatformPauseLimiter,
    PlatformNeedManager,
    PlatformFirstManager,
    PlatformConnectManager,
    MediaToolLoopManager,
    MediaFinalStepManager,
    MediaCatalogManager,
    { provide: PluginInvokePort, useClass: PluginInvokeClient },
    { provide: PluginConsentPort, useClass: PluginConsentClient },
    { provide: PluginConnectPort, useClass: PluginConnectClient },
    NarrationService,
    ResearchOrchestratorManager,
    // A reply that only promised a search is finished, not stored as the answer (ADR-227).
    SearchContinuationManager,
    // Read it all, write it all (ADR-231).
    LongInputReaderManager,
    LongOutputManager,
    // Open, extract and re-pack an uploaded archive (ADR-312).
    ArchiveOperationClient,
    ArchiveTurnManager,
    // ADR-315: the file behind a link or an attachment, handed back in the asked format.
    LinkFileClient,
    FileRenderClient,
    GeneratedAssetClient,
    LinkFileTurnManager,
    // One file turn for every chat surface (rule 59).
    FileTransformClient,
    FileLibraryClient,
    PlatformMediaClient,
    TurnIntentClient,
    FileDeleteTokenStore,
    FileRefsManager,
    FileHelperModelManager,
    PlatformFileManager,
    OfficeEditPlanManager,
    FileLibraryManager,
    RenderedFileClient,
    FileChainManager,
    FileMakerManager,
    FileDispatchManager,
    FileTurnManager,
    FileDeleteAnswerService,
    SurfaceFileTurnManager,
    SurfaceLongIoManager,
    SurfacePromisedSearchManager,
    ChatMessagesService,
    AnswerRepairManager,
    BestOfNManager,
    TaskDecompositionManager,
    ChatExecutionManager,
    GeminiFilesApiManager,
    ConsensusExecutionManager,
    ContextAssemblyManager,
    SaveToContextManager,
    ContextSaveClient,
    ContextSaveOrchestratorManager,
    ContextSaveChoiceService,
    ContextSaveProposalService,
    MessageSaveToContextService,
    ReplyChoiceRepository,
    ReplyChoiceService,
    // ADR-359: picture cards from the pages an answer cites.
    WebPictureClient,
    AnswerPicturesRepository,
    PictureCheckManager,
    AnswerPicturesManager,
    AnswerPicturesService,
    // Registered because ChatContextGatewayManager injects it. Everywhere
    // else in this service it is built with `new` — its cache is static, so an
    // instance carries no state — and it had therefore never needed to be a
    // provider. Injecting it keeps the gateway's spec able to hand it a fake
    // rather than letting a unit test reach the network.
    AttachmentInfoClient,
    ModelContextWindowClient,
    ModelCapabilityClient,
    PromptCachePolicyService,
    ModelOutputLimitClient,
    ModelUnavailableClient,
    AttachmentDeliveryManager,
    VisionHelperCandidatesClient,
    VisionHelperManager,
    DerivedImageDescriptionStore,
    VideoFramesClient,
    VideoDeliveryManager,
    TtsVoiceCandidatesClient,
    SpeechChainClient,
    SpeechConnectorClient,
    SpeechPreferencesClient,
    SpeechProviderClient,
    SpeechFileStoreClient,
    ImageGenerationLinkClient,
    VideoGenerationManager,
    VideoProjectDispatchManager,
    VideoStoryRefundManager,
    VideoStoryRefundRepository,
    SpeechSynthesisManager,
    SpeechJobManager,
    SpeechJobLockStore,
    SpeechJobCancelStore,
    ProviderBreakerStore,
    ProviderCircuitBreakerManager,
    ProviderBreakerAdminService,
    // Per-user concurrency cap on simultaneous AI generation calls
    // (docs/11-runbooks/dos-resilience-controls.md §3).
    GenerationConcurrencyService,
    MessageSpeechService,
    ChatContextGatewayManager,
    ModeExecutionGatewayManager,
    ContextComposerManager,
    CrossThreadRetrievalManager,
    CrossThreadRetrievalRepository,
    EscalationChainManager,
    FallbackExecutorManager,
    ParallelExecutionManager,
    CompareJudgeManager,
    ResearchEnricherManager,
    // Platform video, post and image links (ADR-271): every surface reads them through this one manager.
    MediaLinkClient,
    PlatformContentClient,
    MediaLinkManager,
    MediaLinkClaimStore,
    QualityCheckManager,
    JudgeRefereeManager,
    VerifierManager,
    PipelineManager,
    InterruptedRunManager,
    TurnShutdownManager,
    BackgroundRunRepository,
    TurnChargeRepository,
    TurnRunStore,
    CostEnsembleManager,
    RolePackManager,
    SearchFirstManager,
    ChatStreamBusService,
    ChatStreamService,
    RouterTraceStreamService,
    StreamCancellationService,
    StreamControlService,
    ResearchProgressBridgeService,
    ProviderStreamExecutor,
    AccessControlService,
    ModelAuthorizationMetricsService,
    AdvancedModuleModelSelectionService,
    LocalModelSelectionService,
    ChatMessagesRepository,
    FileDeliveryRecordRepository,
    FileDeliveryRecordService,
    EffortOptionsService,
    ChatThreadsRepository,
    RuntimeV2Store,
    ZeroRetentionMarkerStore,
    TurnClientStore,
    PastedLinkAbuseService,
    ZeroRetentionRepository,
    ZeroRetentionRunStore,
    ZeroRetentionService,
    ZeroRetentionPreviewService,
    RuntimeV2AccessService,
    RuntimeV2RunService,
    RuntimeV2StreamService,
    RuntimeV2CommandService,
    RuntimeV2RunStopService,
    RuntimeV2InputLimitService,
    RuntimeV2ToolLaneService,
    RuntimeV2LoopManager,
    RuntimeV2RequestHelperManager,
    RuntimeV2ResearchManager,
    RuntimeV2OutsideReadingManager,
    RuntimeV2ChatTurnManager,
    { provide: RUNTIME_V2_RESEARCH_RUNNER, useExisting: ChatMessagesService },
    RuntimeV2ToolCatalogStore,
    RuntimeV2StepUsageStore,
    RuntimeV2ToolCatalogService,
    RuntimeV2ThreadActivityService,
  ],
  exports: [ChatMessagesService, ChatMessagesRepository, FileDeliveryRecordService],
})
export class ChatMessagesModule {}
