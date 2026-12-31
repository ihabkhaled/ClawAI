import type {
  ContextSaveMode,
  ContextSaveProposal,
  DeepResearchQuoteLine,
} from '@claw/shared-types';

import type {
  AiReasoningVisibility,
  AiStreamProgressConfidence,
  AiStreamStage,
  FallbackFailureType,
  JudgeResponseType,
  JudgeReviewDecision,
  MessageFeedback,
  MessageRole,
  RoutingMode,
  StreamBottleneckStage,
  StreamEventType,
  VisibleProgressActorType,
  VisibleProgressStageStatus,
  ContextSaveStatus,
  MemoryType,
  SaveFailureReason,
} from '@/enums';
import type { ModelRecencyTier } from '@/enums/model-recency-tier.enum';
import type { ResearchMode } from '@/enums/research-mode.enum';
import type { DeepResearchDisclosureDecision } from '@/types/deep-research-disclosure.types';
import type { DeepResearchScopeWire } from '@/types/deep-research.types';
import type { QuestionAnswersRequest } from '@/types/question-set.types';

import type { AnswerSegment } from './answer-segment.types';
import type { ModelScaleText } from './model-scale.types';
import type { NarrationEntry } from './narration.types';
import type { PluginRefPayload } from './plugin-mention.types';

export type ChatThread = {
  id: string;
  userId: string;
  title: string | null;
  routingMode: RoutingMode;
  lastProvider: string | null;
  lastModel: string | null;
  preferredProvider: string | null;
  preferredModel: string | null;
  contextPackIds: string[];
  isPinned: boolean;
  isArchived: boolean;
  systemPrompt: string | null;
  temperature: number | null;
  maxTokens: number | null;
  judgeEnabled: boolean;
  judgeModel: string | null;
  criticEnabled: boolean;
  criticModel: string | null;
  qualityThreshold: number | null;
  maxReRouteAttempts: number | null;
  // Integration V2 — per-thread toggles
  useMemory: boolean;
  useContext: boolean;
  /** ADR-087 — "use relevant previous chats". Opt-in; absent means false. */
  useCrossThreadContext?: boolean;
  /** Branch lineage — set by the server when this thread was branched. */
  branchedFromThreadId?: string | null;
  branchedFromMessageId?: string | null;
  branchRootThreadId?: string | null;
  /** F095 - the repository the thread was started in (credential-free). */
  repositoryRef?: ThreadRepositoryRef | null;
  createdAt: string;
  updatedAt: string;
  _count?: { messages: number };
};

/** Mirrors chat-service `RepositoryRefDto`. */
export type ThreadRepositoryRef = {
  name: string;
  remoteUrl?: string;
  branch?: string;
};

/** One thread as a lineage view names it. */
export type ThreadLineageEntry = {
  id: string;
  title: string | null;
  createdAt: string;
  branchedFromMessageId: string | null;
};

/** `GET /chat-threads/:id/lineage` — where a thread sits in its branch family. */
export type ThreadLineage = {
  threadId: string;
  parent: ThreadLineageEntry | null;
  /** True when this thread was branched from a chat that has since been deleted. */
  parentDeleted: boolean;
  forkMessageId: string | null;
  branches: ThreadLineageEntry[];
};

/** A lineage entry resolved for display: label and destination. */
export type ThreadLineageLink = {
  id: string;
  label: string;
  href: string;
};

export type ChatMessage = {
  id: string;
  threadId: string;
  role: MessageRole;
  content: string;
  provider: string | null;
  model: string | null;
  routingMode: RoutingMode | null;
  routerModel: string | null;
  usedFallback: boolean;
  inputTokens: number | null;
  outputTokens: number | null;
  feedback: MessageFeedback | null;
  latencyMs: number | null;
  metadata: Record<string, unknown> | null;
  createdAt: string;
};

/**
 * What a whole coding-agent run used, as chat-service stored it on the final
 * answer (`metadata.runtimeV2.runTotals`). The message's own token counts are the
 * LAST model call's; these add up every call of the run. Only present for a run
 * of more than one step.
 */
export type AgentRunTotals = {
  steps: number;
  inputTokens: number;
  outputTokens: number;
};

export type JudgeReview = {
  version: 1;
  judgeDecision: JudgeReviewDecision;
  judgeModel: string;
  judgeDisplayName: string;
  judgeConfidence: number;
  judgeReasoning: string;
  judgeSummary: string;
  judgeResponse: string;
  judgeResponseType: JudgeResponseType;
  criticModel: string;
  criticDisplayName: string;
  criticFeedback: string[];
  criticScore: number;
  // Human-readable single-sentence verdict from the critic. Empty string when
  // critic was not requested; set to a parse-failure marker when the critic
  // ran but its response could not be parsed. The modal uses this to decide
  // which surfacing path to take (not-requested / parse-failed / has feedback).
  criticSummary: string;
  criticRequested: boolean;
  criticParseFailed: boolean;
  originalExecutionModel: string;
  originalExecutionDisplayName: string;
  originalAnswerSnapshot: string;
  revisedAnswer: string | null;
  escalatedAnswer: string | null;
  judgeLatencyMs: number;
  criticLatencyMs: number;
  judgeTotalLatencyMs: number;
  judgeMetadata: {
    category: string;
    recommendedChanges: string[];
  };
  judgeDialogAvailable: boolean;
  generatedAt: string;
};

export type CreateThreadRequest = {
  title?: string;
  systemPrompt?: string;
  temperature?: number;
  maxTokens?: number;
  preferredProvider?: string;
  preferredModel?: string;
  contextPackIds?: string[];
};
export type UpdateThreadRequest = {
  isPinned?: boolean;
  isArchived?: boolean;
  title?: string;
  systemPrompt?: string | null;
  temperature?: number | null;
  maxTokens?: number | null;
  preferredProvider?: string | null;
  preferredModel?: string | null;
  contextPackIds?: string[];
  judgeEnabled?: boolean;
  judgeModel?: string | null;
  criticEnabled?: boolean;
  criticModel?: string | null;
  qualityThreshold?: number | null;
  maxReRouteAttempts?: number | null;
  // Integration V2 — per-thread toggles
  useMemory?: boolean;
  useContext?: boolean;
  useCrossThreadContext?: boolean;
};
export type CreateMessageRequest = {
  threadId: string;
  content: string;
  routingMode?: RoutingMode;
  provider?: string;
  model?: string;
  modelDisplayName?: string;
  fileIds?: string[];
  /** A drawn inpainting mask (PNG file id); only meaningful with fileIds[0] as the source image. */
  maskFileId?: string;
  researchMode?: ResearchMode;
  researchProviderId?: string;
  /** Deep research: the user saw the price of this one job and agreed. */
  confirmedPaid?: boolean;
  /** The price (micro-USD) the user saw; the server refuses the send if it changed. */
  confirmedPriceMicroUsd?: number;
  /** The budget bought for this Deep research job (micro-USD); the server holds it from credit. */
  budgetMicroUsd?: number;
  /** The options added to that budget, at the quoted prices. */
  deepResearchOptions?: DeepResearchQuoteLine[];
  /** Idempotency key made once per press of Send. */
  clientRequestId?: string;
  /** Deep research: what the report should look at most closely. */
  focus?: string;
  /** Deep research: the user chose the smaller report. */
  smallerReport?: boolean;
  disclosureConsent?: DeepResearchDisclosureDecision;
  /** Selections from earlier messages this turn replies to (Batch 2). */
  quotes?: MessageQuoteRequest[];
  /** Choices made in the questions panel; the server writes the message text from them. */
  questionAnswers?: QuestionAnswersRequest;
  /** ASK (default) proposes a save first; AUTO saves at once like ADR-134 (ADR-168). */
  contextSaveMode?: ContextSaveMode;
  /** The plugins this message @mentioned; chat-service offers only their tools to the model. */
  pluginRefs?: PluginRefPayload[];
} & DeepResearchScopeWire;

/**
 * How to answer again (Batch 4). Absent = the old behaviour (the thread's pinned
 * model, else the original mode). AUTO re-routes; MANUAL_MODEL needs both ids.
 */
export type RegenerateMessageRequest = {
  routingMode?: RoutingMode;
  provider?: string;
  model?: string;
  /** ASK (default) proposes a detected save first; AUTO saves at once (ADR-168). */
  contextSaveMode?: ContextSaveMode;
};

/**
 * One source an answer was written from, as chat-service stored it
 * (`metadata.citations`): `index` is the `[n]` the model was shown.
 */
export type MessageCitation = {
  index: number;
  title: string | null;
  url: string;
  snippet: string;
};

/** What an answer recorded about a chat save (`metadata.contextSave`, ADR-134). */
export type ContextSaveRecord = {
  status: ContextSaveStatus;
  memory?: { id: string; type: MemoryType; preview: string; link: string };
  memoryFailure?: SaveFailureReason;
  pack?: { id: string; name: string; created: boolean; link: string };
  packFailure?: SaveFailureReason;
  /** Present while `status` is PROPOSED: the pre-filled save the user confirms (ADR-168). */
  proposal?: ContextSaveProposal;
  /** Error code of the last confirm that saved only part of the proposal; status is back to PROPOSED. */
  proposalError?: string;
  pending?: {
    suggestedName: string;
    options: { id: string; name: string }[];
  };
};

/** The "which pack?" answer: one offered pack, or a new one. */
export type ContextSaveChoiceRequest = { packId: string } | { newPack: true };

/** A quote as the send request carries it: the source id and the words. */
export type MessageQuoteRequest = {
  sourceMessageId: string;
  text: string;
};

/** A quote as stored on a user message's metadata. */
export type MessageQuote = MessageQuoteRequest & {
  sourceRole: MessageRole;
};

/** A quote waiting in the composer; `key` makes the same selection idempotent. */
export type ComposerQuote = MessageQuoteRequest & {
  key: string;
};

/** A selection inside one message that could be quoted, with where to float the button. */
export type QuotableSelection = {
  sourceMessageId: string;
  text: string;
  top: number;
  left: number;
};

/** Per-thread quotes waiting to be sent. Client-only state (rule 03). */
export type QuoteDraftStore = {
  byThread: Record<string, ComposerQuote[]>;
  /** Returns false when the thread already holds the maximum. */
  addQuote: (threadId: string, quote: MessageQuoteRequest) => boolean;
  removeQuote: (threadId: string, key: string) => void;
  clearQuotes: (threadId: string) => void;
};

export type PinThreadParams = {
  id: string;
  isPinned: boolean;
};

export type ArchiveThreadParams = {
  id: string;
  isArchived: boolean;
};

export type UpdateThreadMutationParams = {
  id: string;
  data: UpdateThreadRequest;
};
export type SetFeedbackParams = {
  messageId: string;
  feedback: MessageFeedback | null;
};

export type ThreadsListResponse = {
  data: ChatThread[];
  meta: { total: number; page: number; limit: number; totalPages: number };
};
/**
 * Cursor (keyset) pagination, not offset. `nextBefore` is the id to pass back
 * as `before` to fetch the next older page; `null` means nothing older is
 * left. Offset pagination's page/limit shifted its window whenever a message
 * was appended between two requests, duplicating or dropping rows in the
 * merged list — a cursor anchored to a specific message's id has no such
 * window.
 */
export type MessagesListResponse = {
  data: ChatMessage[];
  meta: { total: number; limit: number; nextBefore: string | null };
};

export type StreamEvent = {
  eventId?: string;
  threadId: string;
  type: StreamEventType;
  sequence?: number;
  stageId?: string;
  status?: VisibleProgressStageStatus;
  createdAt?: string;
  content?: string;
  provider?: string;
  model?: string;
  error?: string;
  label?: string;
  description?: string;
  actorType?: VisibleProgressActorType;
  actorName?: string;
  failedProvider?: string;
  failedModel?: string;
  attempt?: number;
  totalCandidates?: number;
  nextProvider?: string;
  nextModel?: string;
  criticModel?: string;
  judgeModel?: string;
  // --- Rich streaming additions (mirror backend StreamEvent) ---
  streamRunId?: string;
  laneId?: string;
  parallelGroupId?: string;
  messageId?: string;
  stage?: AiStreamStage;
  delta?: string;
  accumulatedChars?: number;
  reasoningDelta?: string;
  reasoningVisibility?: AiReasoningVisibility;
  progressPercent?: number;
  progressConfidence?: AiStreamProgressConfidence;
  metrics?: StreamMetrics;
  usage?: StreamUsage;
  code?: string;
  messageKey?: string;
  retryable?: boolean;
  partialContentPreserved?: boolean;
  /** A work-log line (NARRATION); on a side-by-side surface it also carries the lane's id and model. */
  narration?: NarrationEntry;
};

// --- Discriminated stream-event union (additive, batch-8) -------------------
// StreamEvent above stays the loose wire envelope every OTHER SSE consumer
// (use-orchestration-stages, use-best-of-n-stream, use-parallel-stream,
// role-pack-stage-mapping) parses events as — none of those are touched here.
// useChatStream is the one hook that branches on nearly every
// StreamEventType, so it is also the one place "every field optional
// regardless of `type`" let a read of a field that type never sends compile
// silently. RouterStreamEvent tightens exactly that surface: one member per
// type useChatStream branches on, carrying only the fields that type's wire
// payload actually has, plus an UnhandledStreamEvent catch-all so a
// StreamEventType this hook does not branch on yet (StreamEventType.CHUNK)
// still parses. This is deliberately additive/open, not a full closed
// tightening of StreamEvent itself — see the batch-8 handoff report for the
// scope rationale.
/** One lane's live words in the single chat bubble. */
export type LaneLiveText = {
  label: string;
  content: string;
  reasoning: string;
};

type StreamEventEnvelope = {
  eventId?: string;
  threadId: string;
  createdAt?: string;
};

// Fields shared by every progress-stage-shaped event (the ones useChatStream
// feeds into upsertStage()).
type ProgressStreamEventFields = StreamEventEnvelope & {
  sequence?: number;
  stageId?: string;
  status?: VisibleProgressStageStatus;
  label?: string;
  description?: string;
  actorType?: VisibleProgressActorType;
  actorName?: string;
  provider?: string;
  model?: string;
};

export type RequestAcceptedStreamEvent = ProgressStreamEventFields & {
  type: StreamEventType.REQUEST_ACCEPTED;
};
export type RouterStartedStreamEvent = ProgressStreamEventFields & {
  type: StreamEventType.ROUTER_STARTED;
};
export type RouterCompletedStreamEvent = ProgressStreamEventFields & {
  type: StreamEventType.ROUTER_COMPLETED;
};
export type ToolStartedStreamEvent = ProgressStreamEventFields & {
  type: StreamEventType.TOOL_STARTED;
};
export type ToolCompletedStreamEvent = ProgressStreamEventFields & {
  type: StreamEventType.TOOL_COMPLETED;
};
export type ResearchStartedStreamEvent = ProgressStreamEventFields & {
  type: StreamEventType.RESEARCH_STARTED;
};
export type ResearchCompletedStreamEvent = ProgressStreamEventFields & {
  type: StreamEventType.RESEARCH_COMPLETED;
};
export type ProviderSelectedStreamEvent = ProgressStreamEventFields & {
  type: StreamEventType.PROVIDER_SELECTED;
};
export type ModelProgressStreamEvent = ProgressStreamEventFields & {
  type: StreamEventType.MODEL_PROGRESS;
};
export type ResponseStreamingStreamEvent = ProgressStreamEventFields & {
  type: StreamEventType.RESPONSE_STREAMING;
};

export type FallbackAttemptStreamEvent = ProgressStreamEventFields & {
  type: StreamEventType.FALLBACK_ATTEMPT;
  failedProvider?: string;
  failedModel?: string;
  error?: string;
  attempt?: number;
  totalCandidates?: number;
  nextProvider?: string;
  nextModel?: string;
};

export type JudgeEvaluatingStreamEvent = ProgressStreamEventFields & {
  type: StreamEventType.JUDGE_EVALUATING;
  criticModel?: string;
  judgeModel?: string;
};

export type DoneStreamEvent = ProgressStreamEventFields & {
  type: StreamEventType.DONE;
  reasoningVisibility?: AiReasoningVisibility;
  stage?: AiStreamStage;
  metrics?: StreamMetrics;
  usage?: StreamUsage;
};

export type ErrorStreamEvent = ProgressStreamEventFields & {
  type: StreamEventType.ERROR;
  error?: string;
  code?: string;
  messageKey?: string;
  retryable?: boolean;
  partialContentPreserved?: boolean;
  reasoningVisibility?: AiReasoningVisibility;
  stage?: AiStreamStage;
  metrics?: StreamMetrics;
  usage?: StreamUsage;
};

export type ContentDeltaStreamEvent = StreamEventEnvelope & {
  type: StreamEventType.CONTENT_DELTA;
  delta?: string;
  /** Set on a lane of a multi-model run; its words stay apart from the other lanes'. */
  laneId?: string;
  provider?: string;
  model?: string;
  accumulatedChars?: number;
};

export type NarrationStreamEvent = StreamEventEnvelope & {
  type: StreamEventType.NARRATION;
  narration?: NarrationEntry;
};

export type ReplayTruncatedStreamEvent = StreamEventEnvelope & {
  type: StreamEventType.REPLAY_TRUNCATED;
  /** The last sequence the server can no longer send. */
  sequence?: number;
};

export type AssistantSegmentStreamEvent = StreamEventEnvelope & {
  type: StreamEventType.ASSISTANT_SEGMENT;
  segment?: AnswerSegment;
};

export type ReasoningDeltaStreamEvent = StreamEventEnvelope & {
  type: StreamEventType.REASONING_DELTA;
  reasoningDelta?: string;
  laneId?: string;
  provider?: string;
  model?: string;
  reasoningVisibility?: AiReasoningVisibility;
  stage?: AiStreamStage;
  metrics?: StreamMetrics;
  usage?: StreamUsage;
};

export type LifecycleStreamEvent = StreamEventEnvelope & {
  type: StreamEventType.LIFECYCLE;
  reasoningVisibility?: AiReasoningVisibility;
  stage?: AiStreamStage;
  metrics?: StreamMetrics;
  usage?: StreamUsage;
};

export type MetricsStreamEvent = StreamEventEnvelope & {
  type: StreamEventType.METRICS;
  reasoningVisibility?: AiReasoningVisibility;
  stage?: AiStreamStage;
  metrics?: StreamMetrics;
  usage?: StreamUsage;
};

export type UsageStreamEvent = StreamEventEnvelope & {
  type: StreamEventType.USAGE;
  reasoningVisibility?: AiReasoningVisibility;
  stage?: AiStreamStage;
  metrics?: StreamMetrics;
  usage?: StreamUsage;
};

type HandledStreamEventType =
  | StreamEventType.REQUEST_ACCEPTED
  | StreamEventType.ROUTER_STARTED
  | StreamEventType.ROUTER_COMPLETED
  | StreamEventType.TOOL_STARTED
  | StreamEventType.TOOL_COMPLETED
  | StreamEventType.RESEARCH_STARTED
  | StreamEventType.RESEARCH_COMPLETED
  | StreamEventType.PROVIDER_SELECTED
  | StreamEventType.MODEL_PROGRESS
  | StreamEventType.RESPONSE_STREAMING
  | StreamEventType.FALLBACK_ATTEMPT
  | StreamEventType.JUDGE_EVALUATING
  | StreamEventType.DONE
  | StreamEventType.ERROR
  | StreamEventType.CONTENT_DELTA
  | StreamEventType.REASONING_DELTA
  | StreamEventType.LIFECYCLE
  | StreamEventType.METRICS
  | StreamEventType.USAGE
  | StreamEventType.NARRATION
  | StreamEventType.REPLAY_TRUNCATED
  | StreamEventType.ASSISTANT_SEGMENT;

// Any StreamEventType not enumerated above (currently just
// StreamEventType.CHUNK) — kept structurally assignable from the original
// StreamEvent shape so a frame useChatStream does not branch on still parses
// without a cast, instead of forcing an exhaustive closed union in one batch.
export type UnhandledStreamEvent = StreamEvent & {
  type: Exclude<StreamEventType, HandledStreamEventType>;
};

export type RouterStreamEvent =
  | RequestAcceptedStreamEvent
  | RouterStartedStreamEvent
  | RouterCompletedStreamEvent
  | ToolStartedStreamEvent
  | ToolCompletedStreamEvent
  | ResearchStartedStreamEvent
  | ResearchCompletedStreamEvent
  | ProviderSelectedStreamEvent
  | ModelProgressStreamEvent
  | ResponseStreamingStreamEvent
  | FallbackAttemptStreamEvent
  | JudgeEvaluatingStreamEvent
  | DoneStreamEvent
  | ErrorStreamEvent
  | ContentDeltaStreamEvent
  | ReasoningDeltaStreamEvent
  | LifecycleStreamEvent
  | MetricsStreamEvent
  | UsageStreamEvent
  | NarrationStreamEvent
  | ReplayTruncatedStreamEvent
  | AssistantSegmentStreamEvent
  | UnhandledStreamEvent;

// The subset of RouterStreamEvent useChatStream actually feeds into
// upsertStage(): every SimpleProgressStreamEvent member plus the four
// terminal/annotated types each dispatched from their own `if (parsed.type
// === …)` branch.
export type RouterProgressStageEvent =
  | RequestAcceptedStreamEvent
  | RouterStartedStreamEvent
  | RouterCompletedStreamEvent
  | ToolStartedStreamEvent
  | ToolCompletedStreamEvent
  | ResearchStartedStreamEvent
  | ResearchCompletedStreamEvent
  | ProviderSelectedStreamEvent
  | ModelProgressStreamEvent
  | ResponseStreamingStreamEvent
  | FallbackAttemptStreamEvent
  | JudgeEvaluatingStreamEvent
  | DoneStreamEvent
  | ErrorStreamEvent;

// The exact subset PROGRESS_EVENT_TYPES (constants/progress.constants.ts)
// covers — the target type of the isSimpleProgressStreamEvent() guard that
// replaces a plain `PROGRESS_EVENT_TYPES.has(parsed.type)` check (a Set
// membership test does not narrow a discriminated union by itself).
export type SimpleProgressStreamEvent =
  | RequestAcceptedStreamEvent
  | RouterStartedStreamEvent
  | RouterCompletedStreamEvent
  | ToolStartedStreamEvent
  | ToolCompletedStreamEvent
  | ResearchStartedStreamEvent
  | ResearchCompletedStreamEvent
  | ProviderSelectedStreamEvent
  | ModelProgressStreamEvent
  | ResponseStreamingStreamEvent;

// Every event type useChatStream's flushLive() is called with.
export type LiveFlushStreamEvent =
  | ReasoningDeltaStreamEvent
  | LifecycleStreamEvent
  | MetricsStreamEvent
  | UsageStreamEvent
  | DoneStreamEvent
  | ErrorStreamEvent;

// Per-stage wall-clock window captured by the streaming executor. Mirrors
// the BE StreamStageTimestamps shape exactly so the FE can render a
// stage-by-stage timeline without re-deriving the window from elapsedMs.
export type StreamStageTimestamps = {
  startedAtMs: number;
  endedAtMs?: number;
};

// Map of AiStreamStage → timestamp window. Backed by the BE
// `StreamStageTimings` record; key strings are AiStreamStage enum values.
export type StreamStageTimings = Record<string, StreamStageTimestamps>;

// Bottleneck breakdown emitted on the final METRICS frame. Mirrors the BE
// `StreamBottleneck` shape — `stage` is the slowest of model-load /
// prompt-eval / generation; `percentOfTotal` is in [0, 1].
export type StreamBottleneck = {
  stage: StreamBottleneckStage;
  durationMs: number;
  percentOfTotal: number;
};

export type StreamMetrics = {
  elapsedMs: number;
  timeToFirstTokenMs?: number;
  tokensPerSecond?: number;
  generatedTokens: number;
  estimatedTotalOutputTokens?: number;
  progressPercent: number;
  progressConfidence: AiStreamProgressConfidence;
  estimatedCostUsd?: number;
  // ── PR2: rich local-runtime metrics. Populated only on the terminal
  // METRICS frame for Ollama / llama.cpp runs. Undefined for cloud streams.
  modelLoadMs?: number;
  promptEvalMs?: number;
  generationMs?: number;
  totalMs?: number;
  promptTokens?: number;
  outputTokens?: number;
  totalTokens?: number;
  bottleneck?: StreamBottleneck;
  stageTimings?: StreamStageTimings;
};

export type StreamUsage = {
  promptTokens?: number;
  completionTokens?: number;
  reasoningTokens?: number;
  totalTokens?: number;
  finalCostUsd?: number;
  costAvailable: boolean;
};

// Accumulated live-stream state surfaced by useChatStream to the UI.
export type StreamLiveState = {
  content: string;
  reasoning: string;
  reasoningVisibility?: AiReasoningVisibility;
  stage?: AiStreamStage;
  metrics?: StreamMetrics;
  usage?: StreamUsage;
  isStreaming: boolean;
  /** Part of the live text was lost (ADR-287): `content` is empty until the stored answer arrives. */
  isIncomplete?: boolean;
};

// Per-lane live state for parallel/compare runs, keyed by `${provider}:${model}`.
export type LaneStreamState = StreamLiveState & {
  provider: string;
  model: string;
  /** This lane's own work log: reading a big file in parts, continuing a long answer (ADR-231). */
  narration?: NarrationEntry[];
};

export type LaneStreamMap = Record<string, LaneStreamState>;

export type VisibleProgressStage = {
  id: string;
  type: StreamEventType;
  label: string;
  description?: string;
  actorType?: VisibleProgressActorType;
  actorName?: string;
  provider?: string;
  model?: string;
  status: VisibleProgressStageStatus;
  timestamp: number;
  sequence?: number;
  createdAt?: string;
};

export type SseConnection = {
  close: () => void;
};

export type FallbackAttemptInfo = {
  failedProvider: string;
  failedModel: string;
  error: string;
  attempt: number;
  totalCandidates: number;
  nextProvider?: string;
  nextModel?: string;
  timestamp: number;
  failureType?: FallbackFailureType;
};

export type UseEditableTitleReturn = {
  isEditing: boolean;
  editValue: string;
  setEditValue: (value: string) => void;
  isPending: boolean;
  startEditing: () => void;
  cancelEditing: () => void;
  saveTitle: () => void;
  handleKeyDown: (e: React.KeyboardEvent<HTMLInputElement>) => void;
  // Resolved here rather than in EditableTitle: a .tsx may call exactly one
  // controller hook, and useTranslation was its second.
  editLabel: string;
  saveLabel: string;
  cancelLabel: string;
};

export type UseVirtualizedMessagesReturn = {
  messages: ChatMessage[];
  isLoading: boolean;
  /**
   * True whenever a fetch is in flight, including a background refetch.
   *
   * Distinct from `isLoading`, which covers only the first load. Callers that
   * make a DECISION from the transcript need this one: deciding from a list you
   * already know is being replaced is what produced the stream open/abort loop.
   */
  isFetching: boolean;
  isFetchingPreviousPage: boolean;
  isFetchingNextPage: boolean;
  hasPreviousPage: boolean;
  hasNextPage: boolean;
  fetchPreviousPage: () => void;
  fetchNextPage: () => void;
  totalCount: number;
  firstItemIndex: number;
  /** The newest stored row is one the transcript does not show. */
  isNewestMessageHidden: boolean;
};

export type JudgeModelOption = {
  value: string | null;
  label: string;
  /** Not on the user's plan: dimmed and refused in the picker. */
  isLocked?: boolean;
  /** "1M context · 750B params" beside the name (ADR-234). */
  scale?: ModelScaleText;
};

export type MessageRenderItem =
  { kind: 'single'; message: ChatMessage } | { kind: 'parallel'; messages: ChatMessage[] };

export type ParallelExpandedMessage = {
  message: ChatMessage;
  isFastest: boolean;
};

export type UseVirtualizedThreadsReturn = {
  threads: ChatThread[];
  isLoading: boolean;
  isFetchingNextPage: boolean;
  hasNextPage: boolean;
  fetchNextPage: () => void;
  totalCount: number;
};

/** Input for rendering a conversation as a Markdown document. */
export type ThreadMarkdownInput = {
  title: string;
  exportedAt: string;
  messages: readonly ChatMessage[];
};

/**
 * One in-thread search match.
 *
 * A snippet cut around the term, not the message body: the search panel renders
 * one-line previews and jumps to the message when one is chosen.
 */
export type InThreadSearchMatch = {
  messageId: string;
  role: MessageRole;
  snippet: string;
  createdAt: string;
};

/**
 * Where a model sits in the picker's ordering.
 *
 * `tier` 0 is the everyday alias, 1 a pinned dated snapshot of it. `version` is
 * null for a model whose key carries no version at all, which sorts below
 * anything versioned rather than being treated as version zero.
 */
export type ModelRecencyRank = {
  tier: ModelRecencyTier;
  version: number | null;
};
