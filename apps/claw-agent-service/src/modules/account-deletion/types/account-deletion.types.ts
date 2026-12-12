/** What a batch removal reports, the shape of a Prisma `deleteMany` result. */
export type BatchCount = { count: number };

/** What one batch of device removals took with it. */
export type DeviceBatchCounts = {
  devices: number;
  refreshTokens: number;
  routines: number;
  routineSecrets: number;
};

/** What `deleteRemaining` removed once commands and devices are gone. */
export type RemainingCounts = {
  routines: number;
  routineSecrets: number;
  sessions: number;
  repos: number;
  fileEvents: number;
  runnerCredentials: number;
  pairingRequests: number;
  deviceCodeRequests: number;
  invocations: number;
  reviewStamps: number;
  recipeSteps: number;
  recipeRuns: number;
  recipes: number;
  activityEntries: number;
  suggestions: number;
  listings: number;
  installs: number;
  organizations: number;
  organizationPolicies: number;
  memberships: number;
};

export type AccountDeletionCounts = RemainingCounts &
  DeviceBatchCounts & {
    commands: number;
    remoteTriggerKeys: number;
  };

/** One turn of the remote-trigger key sweep: where the scan stands and how many keys it removed. */
export type RemoteTriggerSweep = {
  cursor: string;
  removed: number;
};
