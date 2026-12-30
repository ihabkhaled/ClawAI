/** The admin limits on Deep research charges under the new price rule. */
export type DeepResearchLimits = {
  /** null means the limit cannot be read, and a new paid job must be refused. */
  dailyChargeCapMicroUsd: bigint | null;
  maxExtensionsPerJob: number;
};
