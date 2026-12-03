/**
 * One turn at the user's billed Highlight picks (ADR-257). Chat checks the daily token window before
 * a billed pick and counts the reply only at its charge, so two picks of one user that overlap can
 * pass the same last room. A holder of this turn makes its whole pick (chat check, reply, charge or
 * release) while no other billed pick of that user runs, in any replica. Provided by the tokens
 * module under HIGHLIGHT_PICK_LEASE_PORT, in the API role only.
 */
export type HighlightPickLeasePort = {
  /**
   * Waits for the user's turn. Resolves with the function that gives the turn back (never throws,
   * safe to call twice), or null when the turn did not come: the wait ran out, the signal aborted or
   * the lease store could not answer. A null is retried later and is never a free pass.
   */
  acquire(userId: string, signal: AbortSignal): Promise<(() => Promise<void>) | null>;
};
