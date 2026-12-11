import { ANSWER_SEGMENT_MAX_COUNT } from '@/constants/answer-segment.constants';
import type { AnswerSegment } from '@/types/answer-segment.types';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isText(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function toSegments(raw: unknown): AnswerSegment[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  return raw
    .filter(isText)
    .slice(0, ANSWER_SEGMENT_MAX_COUNT)
    .map((text, index) => ({ index, text }));
}

/**
 * The interim texts stored on an assistant message (`metadata.answerSegments`). Older messages have
 * no key; anything malformed is dropped, never thrown.
 */
export function readAnswerSegments(
  metadata: Record<string, unknown> | null | undefined,
): AnswerSegment[] {
  return toSegments(metadata?.['answerSegments']);
}

/** The interim texts of one Compare lane: the lane result first, else its stored message. */
export function readLaneAnswerSegments(lane: {
  answerSegments?: unknown;
  message?: { metadata?: unknown };
}): AnswerSegment[] {
  if (lane.answerSegments !== undefined) {
    return toSegments(lane.answerSegments);
  }
  const stored = lane.message?.metadata;
  return isRecord(stored) ? readAnswerSegments(stored) : [];
}

/**
 * The live list after one `assistant_segment` frame, in index order. A repeated index replaces its
 * text; a malformed frame leaves the list as it was.
 */
export function applyAnswerSegment(
  segments: readonly AnswerSegment[],
  frame: unknown,
): AnswerSegment[] {
  const current = [...segments];
  if (!isRecord(frame)) {
    return current;
  }
  const { index, text } = frame;
  if (
    typeof index !== 'number' ||
    !Number.isInteger(index) ||
    index < 0 ||
    index >= ANSWER_SEGMENT_MAX_COUNT ||
    !isText(text)
  ) {
    return current;
  }
  return [...current.filter((segment) => segment.index !== index), { index, text }].sort(
    (left, right) => left.index - right.index,
  );
}
