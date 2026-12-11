import { StreamEventType } from '../../../common/enums';
import {
  CHAT_STREAM_REPLAY_GAP_ID_SEGMENT,
  CHAT_STREAM_REPLAY_LIMIT,
} from '../constants/chat-stream-bus.constants';
import type { StreamEvent } from '../types/stream.types';

/**
 * The last sequence a reader can no longer get, or undefined when the replay is
 * whole (ADR-287).
 *
 * `run` is the buffered frames of the latest run, oldest first, and
 * `bufferedCount` is the length of the raw Redis list.
 *
 * - A resume (`afterSequence`) lost frames when the oldest one left is not the
 *   very next one: sequences are assigned and stored in one Lua step, so they
 *   have no holes of their own.
 * - A fresh replay has nothing to compare with. It lost frames when the list is
 *   at its cap (so it has been trimmed) and the run's REQUEST_ACCEPTED is gone.
 *
 * Both are read from Redis, so every replica gives the same answer.
 */
export function findDroppedThroughSequence(
  run: StreamEvent[],
  bufferedCount: number,
  afterSequence: number | undefined,
): number | undefined {
  const oldest = run[0];
  if (oldest?.sequence === undefined || oldest.sequence <= 1) {
    return undefined;
  }
  const lost =
    afterSequence === undefined
      ? bufferedCount >= CHAT_STREAM_REPLAY_LIMIT &&
        oldest.type !== StreamEventType.REQUEST_ACCEPTED
      : oldest.sequence > afterSequence + 1;
  return lost ? oldest.sequence - 1 : undefined;
}

/** The marker sent ahead of an incomplete replay. It carries no text: clients word it themselves. */
export function buildReplayTruncatedFrame(threadId: string, droppedThrough: number): StreamEvent {
  return {
    eventId: `${threadId}:${CHAT_STREAM_REPLAY_GAP_ID_SEGMENT}:${String(droppedThrough)}`,
    sequence: droppedThrough,
    threadId,
    type: StreamEventType.REPLAY_TRUNCATED,
    createdAt: new Date().toISOString(),
  };
}
