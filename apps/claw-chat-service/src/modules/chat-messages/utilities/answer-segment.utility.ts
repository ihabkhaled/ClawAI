import { ChatSurface } from '../../../common/enums/chat-surface.enum';
import {
  ANSWER_SEGMENT_MAX_CHARS,
  ANSWER_SEGMENT_MAX_COUNT,
  TRAILING_HIGH_SURROGATE_PATTERN,
} from '../constants/answer-segment.constants';
import type { KeepAnswerSegmentInput } from '../types/answer-segment.types';
import type { LlmResponse } from '../types/execution.types';
import { splitBufferedReasoning } from './buffered-reasoning.utility';

/**
 * Keeps what a model said in a turn that also asked for a tool, as its own bubble above the final
 * answer (ADR-289). Its reasoning is removed (rule 56). Call it once the turn's reply is complete,
 * so the live frame follows any text that turn streamed.
 *
 * Only a chat answer shows its bubbles live: Compare lanes and lab steps share their thread's
 * stream, so theirs appear with the stored message.
 */
export function keepAnswerSegment(input: KeepAnswerSegmentInput): void {
  const { segments, context, threadId, stream } = input;
  const text = toSegmentText(input.content);
  if (text.length === 0 || segments.length >= ANSWER_SEGMENT_MAX_COUNT) return;
  segments.push(text);
  const isChatAnswer =
    (context.platformSurface ?? ChatSurface.CHAT) === ChatSurface.CHAT &&
    context.mediaFinalStep !== true;
  if (isChatAnswer && threadId !== undefined && threadId !== '') {
    stream?.emitAssistantSegment(threadId, { index: segments.length - 1, text });
  }
}

/** `{ answerSegments }` when there are any, so an ordinary answer gains no key. */
export function answerSegmentsField(segments: readonly string[] | undefined): {
  answerSegments?: readonly string[];
} {
  return segments === undefined || segments.length === 0 ? {} : { answerSegments: segments };
}

/** A capped loop with no wrap-up answers with its last turn's words: never show them twice. */
export function withAnswerSegments(
  response: LlmResponse,
  segments: readonly string[],
): LlmResponse {
  const answer = response.content.trim();
  return { ...response, ...answerSegmentsField(segments.filter((text) => text !== answer)) };
}

function toSegmentText(content: string): string {
  const cut = splitBufferedReasoning(content).content.trim().slice(0, ANSWER_SEGMENT_MAX_CHARS);
  return cut.replace(TRAILING_HIGH_SURROGATE_PATTERN, '');
}
