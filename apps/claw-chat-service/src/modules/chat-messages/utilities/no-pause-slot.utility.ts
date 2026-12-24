/** A pause slot for a caller with no limiter wired: nothing to release. */
export function noPauseSlot(): void {
  // Nothing was taken, so there is nothing to give back.
}
