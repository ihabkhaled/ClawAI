export type AccountDeletionOutcome = {
  /** False for a repeated event (the deletion was already recorded). */
  firstTime: boolean;
  /** False when jobs were left after the batch cap. */
  complete: boolean;
};
