/** What one pass of the account deletion did. */
export type AccountDeletionOutcome = {
  /** False for a repeated event: the deletion was already recorded. */
  firstTime: boolean;
  /** False when a step was still not empty after its batch cap. */
  complete: boolean;
};
