/** A deletion that is still being worked on: the id is there until the purge is complete. */
export type DueAccountPurge = {
  accountHash: string;
  userId: string;
  eventId: string;
  attempts: number;
  createdAt: Date;
};

/** What removing one account's files did in a pass. */
export type AccountPurgeFiles = {
  removed: number;
  failed: number;
};

/** What one pass over an account did. */
export type AccountPurgePass = {
  removed: number;
  failed: number;
  remaining: number;
};
