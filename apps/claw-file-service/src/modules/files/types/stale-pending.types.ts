/** What one stale-PENDING pass did: archives ended FAILED, every other row ended COMPLETED. */
export type StalePendingOutcome = {
  failed: number;
  completed: number;
};
