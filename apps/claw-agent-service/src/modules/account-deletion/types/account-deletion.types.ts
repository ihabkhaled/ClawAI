/** A filtered query that can hand out one page of ids. */
export type PageableIds = {
  select(field: 'id'): {
    limit(count: number): { all(): PromiseLike<ReadonlyArray<{ id: string }>> };
  };
};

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
};

/** How one organization ended for the departing user, from `OrganizationHandoverRepository.leave`. */
export type OrganizationDeparture = {
  /**
   * `absent`: nothing to do (already handled, or the organization is gone). `conflict`: no
   * successor could be promoted; NOTHING was written, and the caller throws so the broker retries.
   */
  outcome: 'absent' | 'left' | 'promoted' | 'deleted' | 'conflict';
  /** Access policies removed with a deleted organization. */
  policies: number;
};

/** What the organization step removed or handed over, summed over every organization of the user. */
export type OrganizationHandoverCounts = {
  /** Organizations deleted because the user was the last member. */
  organizations: number;
  organizationPolicies: number;
  /** Memberships removed from organizations that stay (a promotion counts here too). */
  memberships: number;
  /** Organizations whose only OWNER left and whose longest-standing admin or member became OWNER. */
  ownersPromoted: number;
};

export type AccountDeletionCounts = RemainingCounts &
  OrganizationHandoverCounts &
  DeviceBatchCounts & {
    commands: number;
    remoteTriggerKeys: number;
  };

/** One turn of the remote-trigger key sweep: where the scan stands and how many keys it removed. */
export type RemoteTriggerSweep = {
  cursor: string;
  removed: number;
};
