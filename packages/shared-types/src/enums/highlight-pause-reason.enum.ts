/** Why a job is PAUSED_CREDITS. */
export enum HighlightPauseReason {
  /** The wallet refused a hold (HTTP 402). */
  CREDITS = 'CREDITS',
  /** The next charge would pass the amount the user approved. */
  APPROVED_CAP = 'APPROVED_CAP',
}
