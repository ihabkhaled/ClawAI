export type AccountDeletionCounts = {
  installs: number;
  credentials: number;
  consents: number;
  invocations: number;
  servers: number;
};

/** What the batched audit delete did: the rows removed, and whether none are left. */
export type InvocationPurge = {
  removed: number;
  complete: boolean;
};
