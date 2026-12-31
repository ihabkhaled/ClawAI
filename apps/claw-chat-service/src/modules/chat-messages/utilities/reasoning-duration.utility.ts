import type { LlmResponse, ReasoningDurationFields } from '../types/execution.types';
import type { LoopState } from '../types/provider-stream-executor.types';

/**
 * The measured thinking time, or nothing. A span that was not measured, or is zero, is left out: a missing
 * duration is never written as zero.
 */
export function reasoningDurationOf(source: ReasoningDurationFields): ReasoningDurationFields {
  const duration = source.reasoningDurationMs;
  return duration !== undefined && duration > 0 ? { reasoningDurationMs: duration } : {};
}

/** The span the stream loop measured: from the start of the thinking to the first answer text. */
export function measuredReasoningSpan(
  state: Pick<LoopState, 'reasoningStartedAtMs' | 'reasoningEndedAtMs'>,
): ReasoningDurationFields {
  const { reasoningStartedAtMs, reasoningEndedAtMs } = state;
  return reasoningStartedAtMs === undefined || reasoningEndedAtMs === undefined
    ? {}
    : reasoningDurationOf({ reasoningDurationMs: reasoningEndedAtMs - reasoningStartedAtMs });
}

/** Two joined passes: a total only when every pass that thought was measured. */
export function joinedReasoningDuration(
  first: LlmResponse,
  next: LlmResponse,
): ReasoningDurationFields {
  if (next.reasoning === undefined) {
    return reasoningDurationOf(first);
  }
  if (first.reasoning === undefined) {
    return reasoningDurationOf(next);
  }
  return first.reasoningDurationMs === undefined || next.reasoningDurationMs === undefined
    ? {}
    : { reasoningDurationMs: first.reasoningDurationMs + next.reasoningDurationMs };
}
