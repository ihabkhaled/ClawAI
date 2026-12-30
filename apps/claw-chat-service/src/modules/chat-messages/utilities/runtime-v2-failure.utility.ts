import { HttpStatus } from '@nestjs/common';

import { BusinessException } from '../../../common/errors';
import {
  RUNTIME_V2_ACCESS_REFUSAL_CODES,
  RUNTIME_V2_ANNOUNCEMENT_EXCERPT_CHARACTERS,
  RUNTIME_V2_EMPTY_RESPONSE_CODE,
  RUNTIME_V2_FAILURE_MESSAGE_CHARACTERS,
  RUNTIME_V2_READ_ONLY_REPAIR_INSTRUCTION,
  RUNTIME_V2_STREAM_ERROR_EVENT_TYPE,
  RUNTIME_V2_UNKNOWN_FAILURE_CODE,
} from '../constants/runtime-v2-failure.constants';
import {
  RUNTIME_V2_REPAIR_ATTEMPTS,
  RUNTIME_V2_REPAIR_DIAGNOSIS_CHARACTERS,
  RUNTIME_V2_REPAIR_DIAGNOSIS_PREFIX,
  RUNTIME_V2_REPAIR_INSTRUCTION,
  RUNTIME_V2_TRUNCATED_TOOL_CALL_MARKER,
  RUNTIME_V2_TRUNCATED_TOOL_CALL_MESSAGE,
  RUNTIME_V2_TRUNCATION_REPAIR_ATTEMPTS,
  RUNTIME_V2_TRUNCATION_REPAIR_INSTRUCTION,
  RUNTIME_V2_TRUNCATION_SHRINK_DEMANDS,
} from '../constants/runtime-v2-model-output.constants';
import type { LlmResponse } from '../types/execution.types';
import type { RuntimeV2TerminalReason } from '../types/runtime-v2-store.types';
import { RuntimeV2ReadOnlyRefusal } from './runtime-v2-read-only-refusal.error';
import { classifyModelTurn, isUnansweredTurn } from './model-turn.utility';

/**
 * Turns a thrown value into the bounded reason carried on `run.failed`.
 *
 * A failed run used to terminalize with an empty payload, so the client could
 * show that the run died but never why — every live failure meant reading
 * server logs. The message is truncated because it ends up on an event whose
 * payload is size-bounded, and it is never allowed to carry a stack trace,
 * which is where incidental paths and values tend to leak.
 */
export function runtimeV2TerminalReason(error: unknown): RuntimeV2TerminalReason {
  if (error instanceof BusinessException) {
    return { code: error.code, message: truncate(error.message) };
  }
  if (error instanceof Error) {
    return { code: RUNTIME_V2_UNKNOWN_FAILURE_CODE, message: truncate(error.message) };
  }
  return { code: RUNTIME_V2_UNKNOWN_FAILURE_CODE, message: truncate(String(error)) };
}

/**
 * The terminal event emitted when the SSE observable itself errors.
 *
 * NestJS serializes an errored SSE observable by writing the raw error message
 * onto the data line, so the client received `data: Runtime state is
 * unavailable` — not JSON. Every consumer parses the data line as JSON, so the
 * real error was replaced by a parse failure, and the extension reported the
 * useless "ClawAI stream returned an invalid event" instead of the actual
 * cause. Emitting a well-formed object keeps the failure legible.
 */
export function runtimeV2StreamErrorEvent(error: unknown): Readonly<Record<string, unknown>> {
  const reason = runtimeV2TerminalReason(error);
  return {
    type: RUNTIME_V2_STREAM_ERROR_EVENT_TYPE,
    code: reason.code,
    message: reason.message,
    timestamp: new Date().toISOString(),
  };
}

function truncate(message: string): string {
  const normalized = message.replaceAll(/\s+/gu, ' ').trim();
  if (normalized.length === 0) return 'Runtime run failed without a message';
  return normalized.length <= RUNTIME_V2_FAILURE_MESSAGE_CHARACTERS
    ? normalized
    : `${normalized.slice(0, RUNTIME_V2_FAILURE_MESSAGE_CHARACTERS - 1)}…`;
}

/**
 * Refuses a returned turn that has no text and asks for no tool.
 *
 * Most providers throw on an empty reply before it gets here, but an
 * OpenAI-compatible or Anthropic one can return it. Read as a final answer it
 * ended the run `completed` with nothing in it. It is not asked again: that
 * reply was already paid for, and a retry would be a further paid call.
 */
export function assertRuntimeV2TurnAnswered(response: LlmResponse): void {
  if (!isUnansweredTurn(classifyModelTurn(response))) return;
  throw new BusinessException(
    `Provider ${response.provider} returned no message content`,
    RUNTIME_V2_EMPTY_RESPONSE_CODE,
  );
}

/**
 * A call the output limit cut never runs, whatever arguments survived: a tool with one operation and one target
 * would otherwise run with an empty input. The paid reply stays settled and the model is asked for a shorter one.
 */
export function assertRuntimeV2CallNotCut(response: LlmResponse): void {
  const cut =
    response.toolCallCut === true ||
    ((response.toolCalls?.length ?? 0) > 0 && classifyModelTurn(response).cutOff);
  if (!cut) return;
  throw new BusinessException(
    RUNTIME_V2_TRUNCATED_TOOL_CALL_MESSAGE,
    'MODEL_TOOL_ARGUMENT_INVALID',
  );
}

/**
 * A bounded, single-line quote of what the model actually said.
 *
 * The reason travels on a size-bounded event and is shown to the user, so the
 * announcement is quoted rather than paraphrased — hiding it would leave the
 * user guessing why nothing ran.
 */
export function excerpt(content: string): string {
  const normalized = content.replaceAll(/\s+/gu, ' ').trim();
  return normalized.length <= RUNTIME_V2_ANNOUNCEMENT_EXCERPT_CHARACTERS
    ? normalized
    : `${normalized.slice(0, RUNTIME_V2_ANNOUNCEMENT_EXCERPT_CHARACTERS)}…`;
}

/**
 * The parser's own account of why a tool request was refused.
 *
 * Handed to the model on the repair turn and included in the terminal failure,
 * because "your request was invalid" is not something either a model or a user
 * can act on — and the first parse failure used to be caught and thrown away.
 */
export function repairDiagnosis(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  const normalized = message.replaceAll(/\s+/gu, ' ').trim();
  if (normalized.length === 0) return '';
  const bounded =
    normalized.length <= RUNTIME_V2_REPAIR_DIAGNOSIS_CHARACTERS
      ? normalized
      : `${normalized.slice(0, RUNTIME_V2_REPAIR_DIAGNOSIS_CHARACTERS)}…`;
  return `${RUNTIME_V2_REPAIR_DIAGNOSIS_PREFIX} ${bounded}`;
}

/**
 * Whether a parse rejection is a tool object cut off by the output-token limit.
 *
 * The parser raises the truncation message verbatim for this case, so its first
 * sentence is the marker. Matching on the marker rather than the whole message
 * keeps the check stable when the advice after it is reworded, and it is the
 * advice that gets reworded.
 */
export function isTruncatedToolRequest(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return message.startsWith(RUNTIME_V2_TRUNCATED_TOOL_CALL_MARKER);
}

/** How many repair turns this rejection is worth. */
export function repairAttemptsFor(error: unknown): number {
  return isTruncatedToolRequest(error)
    ? RUNTIME_V2_TRUNCATION_REPAIR_ATTEMPTS
    : RUNTIME_V2_REPAIR_ATTEMPTS;
}

/**
 * The instruction a repair turn carries, chosen by what actually went wrong.
 *
 * A truncated request is not an invalid one, and telling a model its request
 * was invalid when it was merely too long is what made it resend the same body.
 * The size demand escalates with the attempt so three tries converge rather
 * than repeating one unanswerable ask.
 */
export function repairGuidance(error: unknown, attempt: number): string {
  if (error instanceof RuntimeV2ReadOnlyRefusal) return RUNTIME_V2_READ_ONLY_REPAIR_INSTRUCTION;
  if (!isTruncatedToolRequest(error)) {
    return RUNTIME_V2_REPAIR_INSTRUCTION;
  }
  // The last demand is the floor: a fourth truncation would be asked for the
  // same 20 lines rather than an index past the end.
  const index = Math.min(Math.max(attempt, 1) - 1, RUNTIME_V2_TRUNCATION_SHRINK_DEMANDS.length - 1);
  return [RUNTIME_V2_TRUNCATION_REPAIR_INSTRUCTION, RUNTIME_V2_TRUNCATION_SHRINK_DEMANDS.at(index)]
    .filter((value): value is string => value !== undefined)
    .join(' ');
}

/**
 * Whether this is a credit refusal, which ends the run as `run.paused`.
 *
 * `paused` is an END state: there is no resume route, and the journal refuses
 * every further command on the run. The separate event name only tells a client
 * "add credit, then start again" apart from "this run broke". Every other
 * refusal and fault ends as `run.failed`, a used-up quota window included, with
 * its own machine code.
 */
export function isRuntimeV2CreditPause(error: unknown): boolean {
  return error instanceof BusinessException && error.getStatus() === HttpStatus.PAYMENT_REQUIRED;
}

/** True for a refusal about the account (credit, quota, trial, plan), which no retry can change. */
export function isRuntimeV2AccessRefusal(error: unknown): boolean {
  return (
    isRuntimeV2CreditPause(error) ||
    (error instanceof BusinessException && RUNTIME_V2_ACCESS_REFUSAL_CODES.includes(error.code))
  );
}

/** The terminal status for a failure: paused when credit ran out, failed otherwise. */
export function runtimeV2TerminalStatus(error: unknown): 'failed' | 'paused' {
  return isRuntimeV2CreditPause(error) ? 'paused' : 'failed';
}
