// What recording a failed automatic refund attempt did.
export enum AutomaticAttemptOutcome {
  DEFERRED = 'DEFERRED',
  EXHAUSTED = 'EXHAUSTED',
  // The refund was finished or accepted by the gateway meanwhile: nothing was written.
  SETTLED = 'SETTLED',
}
