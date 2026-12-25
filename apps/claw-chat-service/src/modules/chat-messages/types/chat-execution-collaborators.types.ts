import type { AttachmentDeliveryManager } from '../managers/attachment-delivery.manager';
import type { JudgeRefereeManager } from '../managers/judge-referee.manager';
import type { QualityCheckManager } from '../managers/quality-check.manager';
import type { SearchFirstManager } from '../managers/search-first.manager';
import type { JudgeRefereeResult } from './judge-referee.types';
import type { ModelOutputLimitClient } from '../clients/model-output-limit.client';
import type { ModelUnavailableClient } from '../clients/model-unavailable.client';
import type { ProviderCircuitBreakerManager } from '../managers/provider-circuit-breaker.manager';
import type { Logger } from '@nestjs/common';
import type { CachedSettingsReader } from '@claw/shared-settings';
import type { FileWriterCandidatesClient } from '../clients/file-writer-candidates.client';
import type { ContextAssemblyManager } from '../managers/context-assembly.manager';
import type { GeminiFilesApiManager } from '../managers/gemini-files-api.manager';
import type { NativeToolCatalogManager } from '../managers/native-tool-catalog.manager';
import type { ProviderReplyManager } from '../managers/provider-reply.manager';
import type { ProviderStreamExecutor } from '../managers/provider-stream-executor.manager';
import type { SamplingParameterSupportManager } from '../managers/sampling-parameter-support.manager';
import type { AccessControlService } from '../services/access-control.service';
import type { ChatStreamService } from '../services/chat-stream.service';
import type { LocalModelSelectionService } from '../services/local-model-selection.service';
import type { StreamCancellationService } from '../services/stream-cancellation.service';
import type { UnbilledThinkingSpend } from './unbilled-thinking.types';
import type { AiStreamProtocol } from '../../../common/enums';
import type { StreamEventTranslator } from './provider-stream.types';
import type { TokenLedgerContext } from '@claw/shared-types';
import type { PaygCallOptions } from './payg.types';
import type { AssembledContext } from './context.types';
import type { ExecutionOptions } from './execution-options.types';
import type { LlmResponse, MessageRoutedData, ThreadSettings } from './execution.types';

/** Picks the base URL of an Ollama connector from the stored one and the default. */
export type OllamaConnectorBaseUrlResolver = (
  connectorBaseUrl: string,
  fallbackBaseUrl: string,
) => string;

/** Tells the chokepoint a request is about to leave. Call it right before the HTTP request. */
export type ProviderDispatchMarker = (
  context: AssembledContext,
  signal: AbortSignal | undefined,
) => void;

/** `ChatExecutionManager.callProvider`: the one billed way to ask a provider. */
export type ChatProviderCaller = (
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
) => Promise<LlmResponse>;

/** Rewrites an image request using a vision model's reading of the attached image. */
export type ImagePromptBuilder = (userText: string, context: AssembledContext) => Promise<string>;

/** Reads any video among a search's results into the context (ADR-271). */
export type SearchedVideosAdder = (
  context: AssembledContext,
  threadId: string,
  question: string,
  urls: readonly string[],
) => Promise<AssembledContext>;

/** Shapes the attached files to what the answering model can read. */
export type AttachmentDeliverer = (
  context: AssembledContext,
  provider: string,
  model: string,
  executionOptions: ExecutionOptions | undefined,
) => Promise<AssembledContext>;

/** Where and how one cloud stream is opened. */
export type StreamCloudRequest = {
  url: string;
  body: unknown;
  protocol: AiStreamProtocol;
  headers: Record<string, string>;
  allowedHosts: ReadonlySet<string>;
  translateEvent?: StreamEventTranslator;
};

/** What the lane collaborators need from `ChatExecutionManager`: its services and its steps. */
export type ChatExecutionLaneDependencies = {
  logger: Logger;
  contextAssembly: ContextAssemblyManager;
  toolCatalogs: NativeToolCatalogManager;
  providerReplies: ProviderReplyManager;
  samplingSupport: SamplingParameterSupportManager;
  geminiFilesApiManager: GeminiFilesApiManager;
  localModelSelection: LocalModelSelectionService | undefined;
  accessControlService: AccessControlService;
  chatStreamService: ChatStreamService;
  fileWriterCandidates: FileWriterCandidatesClient;
  thinkingOfFailedStreams: WeakMap<Error, UnbilledThinkingSpend>;
  providerStreamExecutor: ProviderStreamExecutor | undefined;
  streamCancellation: StreamCancellationService | undefined;
  callProvider: ChatProviderCaller;
  resolveOllamaBaseUrl: OllamaConnectorBaseUrlResolver;
  markProviderDispatch: ProviderDispatchMarker;
  buildImagePromptFromVision: ImagePromptBuilder;
  withSearchedVideos: SearchedVideosAdder;
  withAttachmentDelivery: AttachmentDeliverer;
  sharedProviderBreaker: ProviderCircuitBreakerManager | undefined;
  modelOutputLimits: ModelOutputLimitClient | undefined;
  modelUnavailable: ModelUnavailableClient | undefined;
  paygRequestedMaxOutputTokens: RequestedOutputCapResolver;
  /** The admin-tunable settings (rule 76); absent in a hand-built spec, where the registry defaults apply. */
  settings: CachedSettingsReader | undefined;
};

/** The output cap a call would ask for before any clamp. */
export type RequestedOutputCapResolver = (
  provider: string,
  context: AssembledContext,
  executionOptions: ExecutionOptions | undefined,
) => number;

/** The lane dependencies the manager receives but keeps no reference to. */
export type ChatExecutionLaneInjections = Pick<
  ChatExecutionLaneDependencies,
  | 'geminiFilesApiManager'
  | 'localModelSelection'
  | 'modelOutputLimits'
  | 'sharedProviderBreaker'
  | 'modelUnavailable'
  | 'settings'
>;

/** One candidate's answer, streamed when it can be, with its progress events. */
export type CandidateInvoker = (
  candidate: { provider: string; model: string },
  executionContext: AssembledContext,
  startTime: number,
  candidateIndex: number,
  threadSettings: ThreadSettings | undefined,
  payload: MessageRoutedData,
  executionOptions: ExecutionOptions,
) => Promise<LlmResponse>;

/** A backup model without media tools: the platform makes the asked media, or answers `undefined`. */
export type MediaWithoutToolsCaller = (
  candidate: { provider: string; model: string },
  context: AssembledContext,
  startTime: number,
  routingMode: string | undefined,
) => Promise<LlmResponse | undefined>;

/** `ChatExecutionManager.runJudgeRefereePipeline`: null when no review applies. */
export type JudgeRefereeRunner = (
  response: LlmResponse,
  context: AssembledContext,
  payload: MessageRoutedData,
  threadSettings?: ThreadSettings,
  fastPathEnabled?: boolean,
) => Promise<JudgeRefereeResult | null>;

/** What a turn's candidate chain needs from `ChatExecutionManager`. */
export type CandidateChainDependencies = {
  logger: Logger;
  chatStreamService: ChatStreamService;
  accessControlService: AccessControlService;
  qualityCheckManager: QualityCheckManager;
  judgeRefereeManager: JudgeRefereeManager;
  searchFirstManager: SearchFirstManager;
  attachmentDelivery: AttachmentDeliveryManager | undefined;
  callProvider: ChatProviderCaller;
  invokeProviderWithProgress: CandidateInvoker;
  runJudgeRefereePipeline: JudgeRefereeRunner;
  withSearchedVideos: SearchedVideosAdder;
  /** Makes the asked media for a backup model that gets no media tools; `undefined` = the model answers. */
  mediaWithoutTools: MediaWithoutToolsCaller;
};
