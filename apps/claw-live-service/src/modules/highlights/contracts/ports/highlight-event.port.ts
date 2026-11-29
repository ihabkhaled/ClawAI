import type { HighlightEventDraft } from '../types/highlight-event.types';

/** Job SSE transport. Provided by realtime under HIGHLIGHT_EVENT_PORT. */
export type EventPort = {
  /** Assigns id and seq, records the frame for replay and fans it out, atomically. */
  publish(jobId: string, event: HighlightEventDraft): Promise<void>;
  /** Drops the replay buffer and sequence of a deleted job. */
  discard(jobId: string): Promise<void>;
};
