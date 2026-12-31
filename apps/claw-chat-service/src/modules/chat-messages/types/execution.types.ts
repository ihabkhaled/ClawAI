import type { PromisedSearchRecord } from './surface-promised-search.types';
import type { PlanFeature } from '@claw/shared-entitlements';
import type { ImageMaskRefusalCode } from '../../../common/enums';
import type {
  NamedModelNoticePayload,
  ResolvedSpeed,
  TokenLedgerContext,
  TokenUsageSource,
  TurnIntentPayload,
} from '@claw/shared-types';
import type { AttemptRecord } from './fallback-executor.types';
import type { FileContentCandidate } from './file-writer.types';
import type { FileDeliveryEntry } from './file-delivery.types';
import type { HelperExecution } from './vision-helper.types';
import type {
  PickedModelFallbackNotice,
  PickedModelSubstitute,
} from './picked-model-fallback.types';
import type { CreditFallbackNotice } from './credit-fallback.types';
import type { JudgeRefereeMetadata } from './judge-referee.types';
import type { RequestedTool } from './search-continuation.types';
import type {
  AnthropicCacheControl,
  AnthropicMessage,
  AnthropicSystemTextBlock,
} from './anthropic-message-shape.types';
import type { GeminiContent, GeminiThinkingConfig, GeminiToolEvidence } from './gemini.types';
import type { VendorServerToolUsage } from './vendor-server-tools.types';
import type { MediaGenerationRef } from './media-tools.types';
import type { PluginCallRecord, PluginNotice } from './plugin-tools.types';
import type {
  OllamaCloudToolCall,
  OllamaCloudToolDefinition,
  OllamaToolTranscript,
  OllamaToolTranscriptTurn,
} from './ollama-cloud-tool.types';
import type {
  AnthropicServerToolSpec,
  AnthropicVendorSource,
  AnthropicVendorToolUnits,
} from './anthropic-vendor-tools.types';
import type {
  AnthropicToolChoice,
  AnthropicToolSpec,
  NormalizedToolCall,
  OpenAiToolCallPayload,
  OpenAiToolChoice,
  OpenAiToolSpec,
} from './provider-tool.types';
import type { StoredVideoObservations } from './video-memory.types';
import type { StoredImageObservation } from './attachment-memory.types';

export type RouteRoadmapStep = {
  stage: 'router' | 'decision' | 'research' | 'tool' | 'execution' | 'fallback';
  provider: string;
  model: string;
  displayName?: string | null;
  description?: string | null;
};

export type ResearchExecutionSummary = {
  runId: string;
  workflow: string;
  toolsUsed: string[];
  helperModels: string[];
  itemCount: number;
  warningCount: number;
  /** Distinct fetch tiers that served the pages (research-service `servedBy`), e.g. CRAWL4AI. Empty when none was measured. */
  fetchStrategies: string[];
};

export type StoredProgressSummaryStep = {
  label: string;
  description?: string | null;
  actorType: 'request' | 'router' | 'model' | 'judge' | 'system';
  actorName?: string | null;
  status: 'completed' | 'error';
};

export type RouteRoadmap = {
  routingMode: string;
  routerModel: string | null;
  selectedProvider: string;
  selectedModel: string;
  finalProvider: string;
  finalModel: string;
  finalDisplayName?: string | null;
  steps: RouteRoadmapStep[];
  research?: ResearchExecutionSummary | null;
  // Live UAT (2026-08-16) — always present on the routing decision that
  // produced this message; threaded through so the frontend's "Why this
  // model?" panel can render a real value instead of "—"/"Unknown".
  confidence?: number | null;
  costClass?: string | null;
};

export type MessageRoutedData = {
  messageId: string;
  threadId: string;
  selectedProvider: string;
  selectedModel: string;
  routingMode: string;
  routerModel?: string | null;
  fallbackProvider?: string;
  fallbackModel?: string;
  fallbackChain?: Array<{ provider: string; model: string }>;
  routeRoadmap?: RouteRoadmap;
  timestamp: string;
  // When the SENDER published the request this decision answers (routing copies it from message.created). A
  // redelivery of one event keeps it; Regenerate and an edit publish a new event with a new one. Absent from an
  // older routing-service: the run id then falls back to `timestamp`.
  requestedAt?: string;
  detectedCategory?: string;
  judgeEnabled?: boolean;
  criticEnabled?: boolean;
  criticModel?: string | null;
  // Phase 6 — workflow live wiring. Null when the routing-service was
  // built before Phase 6, so consumers MUST tolerate `undefined` and
  // fall back to DIRECT_LLM execution (backward compatible).
  selectedWorkflow?: string | null;
  workflowReason?: string | null;
  // Why routing answered UNAVAILABLE / NONE instead of picking a model, as a stable
  // code (MODEL_NOT_ALLOWED_FOR_PLAN). Absent on every decision that picked one.
  routingRefusalCode?: string;
  // Live UAT (2026-08-16) — see RouteRoadmap.confidence/costClass.
  confidence?: number | null;
  costClass?: string | null;
  // F6 (ADR-119) — on a FILE_GENERATION decision made in MANUAL_MODEL, the
  // model the user picked; it writes the file's content first.
  fileWriter?: FileContentCandidate;
  // MANUAL_MODEL smart fallback: what may answer when the picked model fails
  // (at most two are tried), best first, from routing-service.
  pickedModelSubstitutes?: PickedModelSubstitute[];
  // The user named a model in the prompt ("use nano banana to …"): the task with
  // the directive words removed, which the target model receives instead.
  namedModelPrompt?: string;
  // The user named a model that could not be used; the answer says so.
  namedModelNotice?: NamedModelNoticePayload;
  // A Compare, Consensus, Escalation or lab send that was read as file work: no model was chosen, so
  // the file step answers it or says that it could not.
  fileTurnOnly?: true;
  // ADR-218: what the turn should produce, read by a model in any language. A
  // MODEL intent replaces the keyword follow-up rules; absent/HEURISTIC keeps them.
  turnIntent?: TurnIntentPayload;
  // F055 — never on the wire. Set by chat-service itself when the turn's
  // request carried `X-Claw-Zero-Retention: 1`, so the completion event goes
  // out without content and the turn is redacted once it ends.
  zeroRetention?: boolean;
};

export type LlmResponse = {
  /** Set by the file lane when its file came from the converter: the metadata its card reads. */
  fileTurnMetadata?: Record<string, unknown>;
  content: string;
  provider: string;
  model: string;
  inputTokens?: number;
  outputTokens?: number;
  // Feature 2 — token usage transparency. Every model call now produces a
  // complete usage with a fallback estimate when the provider omits native
  // counts. `tokenEstimated` is true when at least one side was estimated,
  // `tokenSource` records NATIVE / ESTIMATED / MIXED, and `tokenContext` tags
  // which call path produced the usage (CHAT, REGENERATE, COMPARE, JUDGE, …).
  tokenEstimated?: boolean;
  tokenSource?: TokenUsageSource;
  tokenContext?: TokenLedgerContext;
  /**
   * The discounted subset of `inputTokens` the provider served from its prompt
   * cache, and the subset of `outputTokens` the model spent thinking.
   *
   * Both are carried on the response because the PAYG reconciliation needs the
   * real split: a cached input token can cost a tenth of a fresh one, and on a
   * reasoning model the thinking tokens are routinely the larger and far more
   * expensive half of the completion. Before this they were dropped here and
   * finalized as zero, which billed a reasoning model at zero on its dominant
   * cost (ADR-078).
   */
  cachedPromptTokens?: number;
  /**
   * The subset of `inputTokens` the provider WROTE into its prompt cache
   * (Anthropic `cache_creation_input_tokens`, F093). Carried so the PAYG
   * finalize bills the write at the model's cache-write rate; absent means none.
   */
  cacheCreationPromptTokens?: number;
  /** Units of Anthropic's own search, fetch and code tools this response used; absent when none ran. Billed per unit. */
  vendorToolUnits?: AnthropicVendorToolUnits;
  /** Pages those tools read or cited, for the user to open. Absent when none. */
  vendorToolSources?: AnthropicVendorSource[];
  /** What OpenAI's or xAI's own tools did in this response (calls and cited pages); absent when none ran. */
  vendorToolUsage?: VendorServerToolUsage;
  /** What Gemini's own tools did in this response; absent when none ran. */
  vendorToolEvidence?: GeminiToolEvidence;
  /** Audio input tokens the provider reported (Gemini); billed at the audio rate. */
  audioPromptTokens?: number;
  /**
   * Audio served from the prompt cache: part of both `cachedPromptTokens` and `audioPromptTokens`, billed at the
   * cached-audio rate and taken out of the fresh audio.
   */
  cachedAudioPromptTokens?: number;
  reasoningTokens?: number;
  /**
   * Tokens the provider counted in its total and in no other field, that no user is billed for: the thinking
   * of a reply with no answer, or a gap nothing proves to be thinking. Proven thinking of an answered reply is
   * in `outputTokens` and `reasoningTokens` instead (ADR-357), so output plus this is what the provider bills.
   */
  unreportedOutputTokens?: number;
  /** Set when this answer followed a promised search on a Compare or Consensus lane (ADR-227). */
  promisedSearch?: PromisedSearchRecord;
  /**
   * True when the output ceiling was cut down to what the remaining PAYG credit
   * could pay for.
   *
   * The user is told rather than handed a quietly short answer — a truncated
   * reply with no explanation reads as the model being bad, not as the wallet
   * being empty.
   */
  paygClamped?: boolean;
  /**
   * What this call cost the user, in integer micro-USD, for a PAYG user only.
   *
   * Set by the chokepoint from auth-service's finalize reply and ONLY when that
   * reply names the user `PAYG` (`paygDisclosableCost`); absent for subscribers,
   * trials, administrators, unmetered calls and any failed or unrecognised
   * settlement, and `0` is a real value. Read by the runtime-v2 loop to publish
   * `run.usage`; never persisted on a message or copied to another surface
   * (F108, rule 37 item 22).
   */
  settledCostMicroUsd?: number;
  latencyMs: number;
  finishReason?: string;
  /**
   * Set on a cancelled answer whose request never left for the provider (the Stop beat it to the network). The
   * chokepoint gives its hold back as CANCELLED instead of settling it, so nothing is billed or counted, and a free
   * allowance slot goes back to the user. A cancelled answer without it was sent: its prompt is billed.
   */
  requestNeverSent?: boolean;
  usedFallback: boolean;
  /**
   * The chain of thought the model streamed, if it streamed one.
   *
   * Produced by ProviderStreamExecutor and, until 2026-08-28, dropped here —
   * so reasoning was visible while the answer was generating and gone the
   * moment the page was refreshed. It is persisted onto the assistant message
   * so the transcript still has it later.
   */
  reasoning?: string;
  /** How long the model thought, measured on the provider stream. Absent means unknown, never zero. */
  reasoningDurationMs?: number;
  imageGenerationId?: string;
  /** The image-service video generation this turn dispatched (ADR-137). */
  videoGenerationId?: string;
  fileGenerationId?: string;
  /** Set instead of a file when the plan's AI-file allowance is used (ADR-110). */
  fileLimit?: FileLimitNotice;
  /**
   * Set instead of a generation when the user's plan does not include the
   * feature the turn needed (ADR-122) — the chat shows a translated upgrade
   * notice from this, not an error.
   */
  planFeatureRefusal?: PlanFeatureRefusalNotice;
  /** Set instead of a generation when image-service refused the drawn mask (422). */
  imageMaskRefusal?: ImageMaskRefusalNotice;
  reRouted?: boolean;
  originalProvider?: string;
  originalModel?: string;
  originalScore?: number;
  reRouteAttempts?: number;
  reRouteReasons?: string[];
  judgeRefereeMetadata?: JudgeRefereeMetadata;
  fastPathUsed?: boolean;
  fastPathEscalated?: boolean;
  executionPath?: 'fast' | 'standard' | 'fast_escalated';
  targetLatencyMs?: number;
  // Phase 6 — workflow live wiring. Set on every assistant response so the
  // FE can render the workflow badge ("Search-first" / "Direct"). Null when
  // the routing decision did NOT carry a workflow selection (legacy / v1).
  workflow?: string | null;
  workflowReason?: string | null;
  // Set only when SEARCH_FIRST attempted to run; carries the outcome
  // (applied, fallback reason, result count, runId for trace).
  searchFirst?: {
    applied: boolean;
    resultCount: number;
    runId: string | null;
    warning: string | null;
  };
  // Phase 5 — per-attempt records (provider/model/duration/status/error)
  // for the FE developer drawer. Empty array when the message succeeded
  // on the very first try with no quality re-route.
  attempts?: AttemptRecord[];
  // Ollama Cloud agentic tool loop transcript. Set only when the assistant
  // turn went through one or more web_search / web_fetch tool calls. The FE
  // renders this as an expandable "Used X web tools" trace under the
  // message bubble.
  toolTranscript?: OllamaToolTranscript;
  // Runtime V2 native tool calling. `toolCalls` carries provider tool calls
  // already reverse-mapped to Runtime tool/version/operation/target identity;
  // `finishedForTools` records that the provider stopped *because* it wanted a
  // tool, which is a normal turn boundary and not an empty response.
  //
  // Both are optional so every existing LlmResponse construction site keeps
  // compiling untouched; absent means "this call carried no tool catalog".
  toolCalls?: readonly NormalizedToolCall[];
  finishedForTools?: boolean;
  /** The output limit cut a tool call: it was not read and nothing may run from this reply. */
  toolCallCut?: boolean;
  // Tools the model asked for although this call offered no catalog (normal chat). A web search among them is
  // a promised search the turn still has to run (ADR-227).
  requestedTools?: readonly RequestedTool[];
  // Plugin tools the answer used (`metadata.pluginCalls`, shown above the answer) and the
  // notices explaining a mentioned plugin that did not run (`metadata.pluginNotices`).
  pluginCalls?: readonly PluginCallRecord[];
  pluginNotices?: readonly PluginNotice[];
  // A platform turn whose tool records show no change on any connected platform (`metadata.platformNoChange`).
  platformNoChange?: true;
  // A read of a connected app failed and was not read later in the turn (`metadata.platformReadFailed`).
  platformReadFailed?: true;
  // Media the chat model made with a media tool this answer (`metadata.mediaGenerations`): the
  // cards shown under the text. Not the same as `imageGenerationId`, which marks a turn that IS a
  // generation and skips token accounting; this answer is a normal, metered chat answer.
  mediaGenerations?: readonly MediaGenerationRef[];
  // What the model said in its tool turns, before the final text (`metadata.answerSegments`,
  // ADR-289): one bubble each. `content` stays the final answer alone.
  answerSegments?: readonly string[];
  // What the speed contract actually granted, plus measured throughput when it
  // was measured. Carrying the resolution (not just the request) is what lets
  // the UI say "requested turbo, ran standard" instead of silently showing a
  // tier that never happened.
  speed?: ResolvedSpeed;
  /**
   * What each attachment actually was for THIS response's lane (ADR-120) —
   * the same decision the payload was built from. Persisted as the assistant
   * message's `metadata.fileDelivery`, the shape compare already writes.
   */
  fileDelivery?: FileDeliveryEntry[];
  /**
   * Helper models that worked for this lane (today: the vision helper). The
   * response's own provider/model stay the conversational model's. Persisted
   * as `metadata.helperExecutions`.
   */
  helperExecutions?: HelperExecution[];
  /** Frame descriptions to save on the answer for later turns. */
  videoObservations?: StoredVideoObservations[];
  /** Image descriptions to save on the answer for later turns. */
  imageObservations?: StoredImageObservation[];
  /**
   * Set when the user's PICKED model failed and a substitute answered instead.
   * Persisted as `metadata.pickedModelFallback` so the bubble says which model
   * failed and which one answered (and whether it costs more).
   */
  pickedModelFallback?: PickedModelFallbackNotice;
  /**
   * Set when a credit model was refused (credit or free requests used up) and an
   * included model answered instead. Persisted as `metadata.creditFallback`.
   */
  creditFallback?: CreditFallbackNotice;
};

export type OllamaGenerateRequest = {
  model: string;
  prompt: string;
  stream?: boolean;
  think?: boolean | string;
  keep_alive?: string;
  images?: string[];
  options?: {
    temperature?: number;
    num_predict?: number;
  };
};

export type OllamaGenerateResponse = {
  model: string;
  createdAt: string;
  response: string;
  thinking?: string;
  done: boolean;
  // Native Ollama generate emits `done_reason` ("stop", "length",
  // "tool_calls", …) alongside `done: true`. We must propagate it so the
  // chat-service can surface ctx-size exhaustion to the FE instead of
  // silently storing a truncated reply as if it had stopped cleanly.
  // Bug-hunt 2026-05-31, Fix 2 (buildOllamaResponse).
  done_reason?: string;
  totalDuration?: number;
  loadDuration?: number;
  promptEvalCount?: number;
  evalCount?: number;
  evalDuration?: number;
};

// Native Ollama /api/chat message shape — content is a plain string and any
// attached images travel on a sibling `images` array carrying raw base64
// payloads (no `data:` prefix). This differs from the OpenAI shape where
// images ride inside content as `image_url` parts.
//
// `tool_call_id` is set on `role: 'tool'` messages so the model can
// correlate a tool result with the call that produced it (Ollama Cloud
// agentic tool-loop). `tool_calls` is echoed back when we re-POST the
// assistant turn that emitted them — Ollama's docs show clients carry
// the prior assistant.tool_calls into the next request so the loop is
// reproducible.
export type OllamaChatMessage = {
  role: string;
  content: string;
  images?: string[];
  tool_call_id?: string;
  tool_calls?: OllamaCloudToolCall[];
};

/** What the turns of one Ollama Cloud tool loop produced. */
export type ToolLoopOutcome = {
  iteration: number;
  capReached: boolean;
  turns: OllamaToolTranscriptTurn[];
  messages: OllamaChatMessage[];
  lastData: OllamaChatResponse | undefined;
  /** What each tool turn said before its call (ADR-289). */
  segments: string[];
};

export type OllamaChatRequest = {
  model: string;
  messages: OllamaChatMessage[];
  stream: boolean;
  options?: {
    temperature?: number;
    num_predict?: number;
  };
  // Native tool descriptors. Two producers share this field because the wire
  // shape is identical: the built-in web_search / web_fetch descriptors, and
  // the translated Runtime V2 catalog (OpenAiToolSpec — same
  // `{type, function:{name, description, parameters}}` envelope). Non-agentic
  // models ignore the field, so it is safe to pass unconditionally.
  tools?: OllamaCloudToolDefinition[];
  // Reasoning toggle. Native Ollama frequently exposes this as a boolean
  // rather than a level, which is why effort on this lane resolves through
  // the boolean resolver and reports that intermediate levels are not
  // distinguishable here.
  think?: boolean | string;
};

export type OllamaChatResponse = {
  model: string;
  created_at?: string;
  message?: {
    role?: string;
    content?: string;
    // A reasoning model on Ollama Cloud puts its chain of thought here and can
    // spend the whole turn on it, leaving `content` empty. The local generate
    // path already carried this field; the cloud chat path did not, so such a
    // turn was indistinguishable from a provider that answered nothing at all.
    thinking?: string;
    // Ollama Cloud agentic tool-call output. Populated only when the
    // model wants the client to execute a web_search / web_fetch call.
    tool_calls?: OllamaCloudToolCall[];
  };
  done?: boolean;
  done_reason?: string;
  prompt_eval_count?: number;
  eval_count?: number;
};

export type OpenAiImageContent = {
  type: 'image_url';
  image_url: { url: string };
};

export type OpenAiTextContent = {
  type: 'text';
  text: string;
};

export type OpenAiContentPart = OpenAiTextContent | OpenAiImageContent;

export type OpenAiChatMessage = {
  role: string;
  content: string | OpenAiContentPart[];
  // Native tool calling. `tool_calls` is echoed back on the assistant turn that
  // requested them; `tool_call_id` correlates a `role: 'tool'` result message
  // to its call. Both are required for a multi-turn tool loop to keep working
  // across the SSE hop where Runtime V2 tools actually execute.
  tool_calls?: OpenAiToolCallPayload[];
  tool_call_id?: string;
};

export type OpenAiChatRequest = {
  model: string;
  messages: OpenAiChatMessage[];
  stream: boolean;
  temperature?: number;
  max_tokens?: number;
  // The reasoning families renamed the output cap and reject `max_tokens`
  // outright. Exactly one of the two is ever sent.
  max_completion_tokens?: number;
  // Asks OpenAI-compatible providers to include a final usage chunk while
  // streaming (token totals). Ignored by providers that don't support it.
  stream_options?: { include_usage: boolean };
  tools?: OpenAiToolSpec[];
  tool_choice?: OpenAiToolChoice;
  // Reasoning effort, where the model accepts one. Only ever set from a value
  // the capability registry says this exact model takes — never a guess, and
  // never a profile the model does not support.
  reasoning?: { effort: string };
  // OpenAI's own spelling, and Gemini's OpenAI-compatible one (ADR-250).
  reasoning_effort?: string;
  // Provider service tier for the speed contract. Absent means standard
  // service — which is also what an unavailable tier resolves to, except that
  // the resolution reports UNSUPPORTED so the degradation stays visible.
  service_tier?: string;
};

export type ThreadSettings = {
  systemPrompt?: string | null;
  temperature?: number | null;
  /**
   * How long the ANSWER may be. Nothing else.
   *
   * It used to double as the size of the whole prompt, so shortening replies
   * shortened memory — see ADR-086 and ModelTokenBudget. Anything that needs
   * an input budget must read `AssembledContext.modelBudget`.
   */
  maxTokens?: number | null;
  /**
   * The selected model's real context window, from the model catalog.
   *
   * Optional because not every call site knows the model yet; absent falls
   * back to a conservative window rather than to `maxTokens`.
   */
  contextWindowTokens?: number | null;
  /**
   * Tokens the prompt carries that the assembler does not build itself (a run's fenced workspace context). Counted
   * against the room history may take, so history is cut rather than the model window overrun.
   */
  reservedPromptTokens?: number;
  /** The plan's input room (`planInputRoomOf`), set by the assembler; absent when no plan limit applies. */
  planInputTokens?: number;
  /** The part of that room files, evidence, memories and packs are shares of. */
  planSharedTokens?: number;
  /** The selected provider, used only to pick a fallback window. */
  provider?: string | null;
  /**
   * The thread's opt-in to reading the user's other conversations. Absent is
   * treated as false — never as "probably fine". ADR-087.
   */
  useCrossThreadContext?: boolean | null;
  /** A ceiling on what those conversations add, in tokens. Absent: only the share of the window. */
  crossThreadMaxTokens?: number;
  /**
   * The thread's memory and context-pack switches. Absent means ON — both
   * columns default to true. They were stored and shown in the UI but never
   * read by generation, so turning them off changed nothing.
   */
  useMemory?: boolean | null;
  useContext?: boolean | null;
  judgeModel?: string | null;
  criticEnabled?: boolean;
  criticModel?: string | null;
  qualityThreshold?: number | null;
  maxReRouteAttempts?: number | null;
  /** The chat model the user picked for this thread (manual mode only). It writes a video's storyboard. */
  pickedModel?: { provider: string; model: string };
};

export type OpenAiChatChoice = {
  index: number;
  // Absent when the provider blocked the reply (Gemini `content_filter`).
  message?: OpenAiChatMessage;
  finish_reason: string;
};

export type OpenAiChatUsage = {
  prompt_tokens: number;
  completion_tokens: number;
  total_tokens: number;
};

export type OpenAiChatResponse = {
  id: string;
  choices: OpenAiChatChoice[];
  usage?: OpenAiChatUsage;
};

export type ConnectorConfigResponse = {
  provider: string;
  apiKey: string;
  baseUrl?: string;
  region?: string;
  // Extra headers for an LLM gateway in front of the provider (F092). Absent
  // when the connector has none. Values are credentials — never logged.
  gatewayHeaders?: Record<string, string>;
  // False when the connector says the provider cannot stream. Absent means
  // "stream" (connector-service does not send it yet), so the internal
  // generate-stream endpoint streams unless a connector explicitly says no.
  supportsStreaming?: boolean;
};

export type ResolvedProviderConfig = {
  baseUrl: string;
  apiKey: string;
  gatewayHeaders?: Record<string, string>;
  supportsStreaming?: boolean;
};

export type FallbackAttemptData = {
  failedProvider: string;
  failedModel: string;
  error: string;
  attempt: number;
  totalCandidates: number;
  nextProvider?: string;
  nextModel?: string;
};

export type CreateAssistantMessageData = {
  threadId: string;
  content: string;
  provider: string;
  model: string;
  routingMode: string;
  inputTokens?: number;
  outputTokens?: number;
  latencyMs: number;
  usedFallback: boolean;
};

/**
 * Body of image-service `POST /api/v1/internal/images/generate`.
 *
 * `threadId` / `userMessageId` tie the generation row to the chat turn that
 * asked for it; `referenceFileId` names the upload the reference bytes came
 * from, so image-service can re-read it on a retry. The assistant message does
 * not exist yet at dispatch (it is stored from this call's answer), so
 * `assistantMessageId` is not sent here — `ImageGenerationLinkClient` links it
 * once the message is stored.
 */
export type ImageGenerateRequest = {
  prompt: string;
  provider: string;
  model: string;
  userId: string;
  isAutoMode?: boolean;
  threadId?: string;
  userMessageId?: string;
  referenceImageBase64?: string;
  referenceImageMimeType?: string;
  referenceFileId?: string;
  /** Pictures after the first one the user attached; image-service checks the count. */
  additionalReferences?: { base64: string; mimeType?: string; fileId?: string }[];
  /** A PNG alpha mask stored in file-service (pack §81); needs `referenceFileId`. */
  maskFileId?: string;
  /** The user's words when `prompt` was rewritten for a reference image (debugging). */
  originalPrompt?: string;
};

export type ImageGenerateResponse = {
  generationId: string;
  status: string;
  provider: string;
  model: string;
};

export type FileGenerateResponse = {
  generationId: string;
  status: string;
  format: string;
};

// Slice D — Anthropic native Messages API request body shape (when
// ENABLE_ANTHROPIC_NATIVE_PDF is on). Anthropic's native endpoint expects
// `system` as a top-level string and per-message `content` as either a
// string or a discriminated content-block array.
export type AnthropicMessagesRequest = {
  model: string;
  messages: AnthropicMessage[];
  stream: boolean;
  // A plain string until prompt caching marks it; block form carries the
  // system breakpoint (F093, applyAnthropicPromptCache).
  system?: string | AnthropicSystemTextBlock[];
  // Automatic (top-level) breakpoint: Anthropic places it on the last cacheable
  // block and moves it forward as the conversation grows.
  cache_control?: AnthropicCacheControl;
  temperature?: number;
  // Anthropic REQUIRES max_tokens on every request, and rejects outright when
  // `tools` is present without it. buildAnthropicMessagesRequestBody supplies a
  // default rather than omitting it whenever a tool catalog is attached.
  max_tokens?: number;
  tools?: (AnthropicToolSpec | AnthropicServerToolSpec)[];
  tool_choice?: AnthropicToolChoice;
  // Anthropic expresses reasoning effort under output_config rather than a
  // top-level field. Same rule as every other lane: only a value this model
  // is known to accept.
  output_config?: { effort: string };
  // Anthropic's speed tier, on supported models/accounts. Absent means
  // standard service — including when a tier was requested but not granted,
  // which the resolution reports as UNSUPPORTED so it stays visible.
  speed?: string;
};

// Slice D — Gemini native generateContent request body shape (when
// ENABLE_GEMINI_FILES_API is on). Gemini expects `contents` (not
// `messages`), with each `content` carrying typed `parts`.
export type GeminiNativeChatRequest = {
  contents: GeminiContent[];
  systemInstruction?: { parts: Array<{ text: string }> };
  generationConfig?: {
    temperature?: number;
    maxOutputTokens?: number;
    thinkingConfig?: GeminiThinkingConfig;
  };
};

export type CloudProviderRequestBody =
  OpenAiChatRequest | OllamaChatRequest | AnthropicMessagesRequest | GeminiNativeChatRequest;

/**
 * Why a file was refused, with the numbers the notice shows (ADR-110). `feature` is set only for
 * file work done without a model (convert, pack, unpack): the card then names file tasks, not
 * AI-written files.
 */
export type FileLimitNotice = {
  used: number;
  limit: number;
  window: string | null;
  feature?: 'FILE_TRANSFORM';
};

/** Which plan feature a turn needed and did not have (ADR-122). */
export type PlanFeatureRefusalNotice = { feature: PlanFeature };

/** Why image-service refused a picture request the user can fix: a mask (pack §81), too many pictures (with the maximum) or pictures switched off. */
export type ImageMaskRefusalNotice = {
  code: ImageMaskRefusalCode;
  max?: number;
  /** Media was already made in this answer: the notice must not say nothing was made or charged. */
  afterResult?: boolean;
};

/** The measured thinking time of a response, on its own. */
export type ReasoningDurationFields = Pick<LlmResponse, 'reasoningDurationMs'>;
