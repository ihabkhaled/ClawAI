import type {
  HighlightEventType,
  HighlightStreamEnvelope,
  HighlightStreamEvent,
} from '@claw/shared-types';

type PublishedStreamEvent = Exclude<
  HighlightStreamEvent,
  { type: HighlightEventType.JOB_SNAPSHOT }
>;

type DraftOf<TEvent> =
  TEvent extends HighlightStreamEnvelope<infer TType, infer TData>
    ? { type: TType; data: TData }
    : never;

/**
 * A frame to publish: the transport adds id, seq, jobId and at. The snapshot is not published; the
 * stream route builds it from the database. Serialized frames are at most HIGHLIGHT_EVENT_MAX_BYTES.
 */
export type HighlightEventDraft = DraftOf<PublishedStreamEvent>;
