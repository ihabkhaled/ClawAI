/** What a caller may say when it gives a hold back and the work did not fail. With no cause it is a failed file. */
export enum FeatureReleaseCause {
  /** Another hold counts the file instead. */
  HANDED_OVER = 'HANDED_OVER',
  /** The user stopped it. */
  CANCELLED = 'CANCELLED',
  /** A part of the platform was full or away, and never got the file. */
  BUSY = 'BUSY',
}
