import { type AiStreamProtocol, type AiStreamStage } from '../../../common/enums';
import {
  type ProviderStreamFinalTimings,
  type StreamToolCallPayload,
  type VendorToolStreamReport,
} from './provider-stream.types';
import { type StreamMetrics, type StreamStageTimestamps } from './stream.types';

// Per-emit context: identifies which stream + lane an emitted fragment belongs
// to so the SSE channel can route it. parallelGroupId/laneId are set only for
// the compare/parallel flow; messageId is set once the assistant row exists.
export type EmitCtx = {
  threadId: string;
  provider: string;
  model: string;
  messageId?: string;
  laneId?: string;
  parallelGroupId?: string;
  protocol: AiStreamProtocol;
};

// Mutable state of the read→normalize→split→emit loop for one streaming run.
// Accumulates assistant content + reasoning, tracks token counts the provider
// reports, throttles metric emits, and carries the cooperative-cancel flag.
// stageTimings records the wall-clock window each lifecycle stage occupied so
// the FE can render a stage timeline + bottleneck breakdown.
// finalTimings holds the nanosecond-precision durations from Ollama's final
// frame, threaded through to the finalize() rich-metrics emit.
export type LoopState = {
  content: string;
  reasoning: string;
  // Wall clock for the reasoning span: the first provider text fragment, and the first answer text after thinking.
  firstTextAtMs?: number;
  reasoningStartedAtMs?: number;
  reasoningEndedAtMs?: number;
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
  // F093: prompt tokens written into the provider's cache. Absent until the
  // provider reports one; carried to the PAYG finalize so the write is billed.
  cacheCreationPromptTokens?: number;
  reasoningTokens?: number;
  audioPromptTokens?: number;
  cachedAudioPromptTokens?: number;
  unreportedOutputTokens?: number;
  // The vendor's own tools, as the stream's usage fragment reported them.
  vendorTools?: VendorToolStreamReport;
  finishReason?: string;
  sawContent: boolean;
  lastMetricsAt: number;
  cancelled: boolean;
  currentStage?: AiStreamStage;
  stageTimings: Map<AiStreamStage, StreamStageTimestamps>;
  finalTimings?: ProviderStreamFinalTimings;
  // Native tool calls the model requested, released whole by the reader at the
  // terminal frame. Empty on every ordinary streamed answer.
  toolCalls?: readonly StreamToolCallPayload[];
  // The metrics emitted at finalize, kept so the caller can report measured
  // throughput instead of a number derived from the requested tier.
  finalMetrics?: StreamMetrics;
};
