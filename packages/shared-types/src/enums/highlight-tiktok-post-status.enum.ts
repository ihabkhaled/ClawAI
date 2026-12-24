/** One TikTok post of one clip (ADR-314). ClawAI holds the clip file until the post ends. */
export enum HighlightTiktokPostStatus {
  /** Waiting for its time. Cancellable. */
  QUEUED = 'QUEUED',
  /** Being sent to TikTok right now. */
  POSTING = 'POSTING',
  /** TikTok accepted it and is downloading or processing the video. */
  PROCESSING = 'PROCESSING',
  PUBLISHED = 'PUBLISHED',
  FAILED = 'FAILED',
  CANCELLED = 'CANCELLED',
  /** TikTok may or may not have the video. ClawAI never sends it again by itself. */
  OUTCOME_UNKNOWN = 'OUTCOME_UNKNOWN',
}
