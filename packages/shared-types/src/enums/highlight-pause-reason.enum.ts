/** Why a job is PAUSED_CREDITS. */
export enum HighlightPauseReason {
  /** The wallet refused a hold (HTTP 402). */
  CREDITS = 'CREDITS',
  /** The next charge would pass the amount the user approved. */
  APPROVED_CAP = 'APPROVED_CAP',
  /**
   * The user's token allowance (the day, or a longer window) has no room for the next model call
   * (ADR-257). Nothing is lost; the job continues when the user resumes after the window resets.
   */
  TOKENS = 'TOKENS',
}
