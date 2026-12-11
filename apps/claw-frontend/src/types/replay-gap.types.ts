import type { StreamEventType } from '@/enums';

/** The two fields gap detection reads off any chat stream frame. */
export type SequencedStreamFrame = {
  type: StreamEventType;
  sequence?: number;
};

/**
 * Fed every frame of one connection. True only for a REPLAY_TRUNCATED frame that
 * covers something this connection never received.
 */
export type ReplayGapDetector = (frame: SequencedStreamFrame) => boolean;
