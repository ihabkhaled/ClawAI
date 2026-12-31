/** The admin limits on Deep research charges under the new price rule. */
export type DeepResearchLimits = {
  /** null means the limit cannot be read, and a new paid job must be refused. */
  dailyChargeCapMicroUsd: bigint | null;
  maxExtensionsPerJob: number;
  /** The least one top-up may add. */
  minTopUpMicroUsd: bigint;
  /** The most one job may be paid, its top-ups included; null with the daily limit, for the same reason. */
  maxBudgetMicroUsd: bigint | null;
};
