import { type AiStreamProtocol } from '../../../common/enums';
import {
  type StreamEventTranslator,
  type StreamToolCallPayload,
  type VendorToolStreamReport,
} from './provider-stream.types';
import { type StreamMetrics } from './stream.types';

// Fully-built streaming request handed to ProviderStreamExecutor. The caller
// (ChatExecutionManager) owns request construction + provider config so the
// executor stays provider-agnostic and only runs the read/normalize/emit loop.
export type StreamExecutionInput = {
  threadId: string;
  messageId?: string;
  laneId?: string;
  parallelGroupId?: string;
  provider: string;
  model: string;
  url: string;
  /**
   * Hosts the request builder declares legitimate for `url`.
   *
   * `assertSafeRequestUrl` allows only the hosts this process's environment
   * names plus what the caller declares, so a stream aimed at an
   * admin-configured connector base URL carries that base URL's host here.
   * Threaded from the builder rather than recomputed from `url`, which would
   * be a tautology. Absent for a `*_SERVICE_URL` destination — those are
   * already on the environment allowlist.
   */
  allowedHosts?: ReadonlySet<string>;
  headers?: Record<string, string>;
  body: unknown;
  protocol: AiStreamProtocol;
  // Set when an OPENAI_SSE request goes to an API with its own events (OpenAI
  // Responses): turns each event into the Chat Completions chunks the reader reads.
  translateEvent?: StreamEventTranslator;
  startMs: number;
  promptTokensEstimate: number;
  maxOutputTokens?: number;
  timeoutMs: number;
  abortSignal: AbortSignal;
};

export type StreamExecutionResult = {
  content: string;
  reasoning: string;
  /** Measured thinking time on a real provider stream; absent when it could not be measured. */
  reasoningDurationMs?: number;
  inputTokens?: number;
  outputTokens?: number;
  /**
   * The discounted subset of `inputTokens` served from the provider's prompt
   * cache, and the subset of `outputTokens` spent thinking.
   *
   * Carried off the stream so the PAYG hold is reconciled against the real
   * price split. A streamed reasoning model that reports neither is billed as
   * if it never thought, which is wrong by the largest component of its bill.
   */
  cachedPromptTokens?: number;
  // F093: prompt tokens written into the provider's cache, for the PAYG finalize.
  cacheCreationPromptTokens?: number;
  reasoningTokens?: number;
  audioPromptTokens?: number;
  cachedAudioPromptTokens?: number;
  /** Tokens in the provider's total and in no other field (hidden thinking). Present only above 0. */
  unreportedOutputTokens?: number;
  /** The vendor's own tools, as the stream's usage fragment reported them. */
  vendorTools?: VendorToolStreamReport;
  finishReason?: string;
  cancelled: boolean;
  // Native tool calls, in the raw shape the stream's own protocol produced.
  // The caller reverse-maps them with `normalizeToolCalls` under the matching
  // dialect. Absent on every ordinary streamed answer.
  toolCalls?: readonly StreamToolCallPayload[];
  // Measured stream metrics, so the caller can report OBSERVED throughput
  // rather than a figure inferred from the requested speed tier.
  finalMetrics?: StreamMetrics;
};

// Per-run identity threaded from the execution loop into the leaf provider
// call so it can emit live deltas on the right thread/message. Absent =>
// non-streaming buffered path (e.g. judge/parallel in slice 1).
export type StreamContext = {
  threadId: string;
  messageId: string;
  // Set for parallel/compare runs so each model streams on its own lane.
  laneId?: string;
  parallelGroupId?: string;
  /**
   * Set by a caller that gives up on the run on its own clock: a Compare lane
   * that timed out (2026-11-29). Aborting it stops the provider request the
   * same way Stop does (the run's registered controller is not replaced), so
   * the provider stops generating and the hold settles on what was streamed.
   * Absent on every other path.
   */
  abortSignal?: AbortSignal;
};

// Input for the simulated path: provider could not stream natively, so a
// fully-buffered response is chunked client-side after arrival. Used by the
// local-Ollama path and the deterministic mock provider.
export type SimulatedStreamInput = {
  threadId: string;
  messageId?: string;
  laneId?: string;
  parallelGroupId?: string;
  provider: string;
  model: string;
  fullContent: string;
  reasoningContent?: string;
  inputTokens?: number;
  outputTokens?: number;
  startMs: number;
  promptTokensEstimate: number;
  maxOutputTokens?: number;
  abortSignal?: AbortSignal;
};
