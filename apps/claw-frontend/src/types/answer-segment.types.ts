/**
 * One piece of text a model wrote between two tool calls, shown as its own bubble above the final answer.
 * Live it arrives in an `assistant_segment` frame; after the run it is `metadata.answerSegments`.
 */
export type AnswerSegment = {
  /** Position in the turn, from 0. A frame with the same index replaces the earlier text. */
  index: number;
  text: string;
};

export type AnswerSegmentsProps = {
  segments: readonly AnswerSegment[];
  className?: string;
};
