import type { HighlightStreamEvent } from '@claw/shared-types';

export type HighlightSseTimings = {
  heartbeatMs: number;
  recheckMs: number;
};

export type HighlightStreamListener = (event: HighlightStreamEvent) => void;

/** Removes a listener registered with the event bus. */
export type HighlightStreamUnsubscribe = () => void;

/** Who is watching which job. */
export type HighlightStreamViewer = {
  jobId: string;
  userId: string;
};
