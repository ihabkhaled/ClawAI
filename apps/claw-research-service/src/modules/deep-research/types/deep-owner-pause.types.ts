/** The registry's rules for an owner pausing their own job (`research.deepJob.ownerPause*`). */
export type DeepOwnerPauseRules = {
  enabled: boolean;
  /** How long one pause may last. */
  maxHours: number;
  /** How often one job may be paused. */
  maxPauses: number;
};

/** The owner-pause fields of the job view; each is absent when it does not apply. */
export type DeepOwnerPauseView = {
  canPause?: boolean;
  /** Asked while a worker held the job: it pauses at the end of the current step. */
  pauseRequested?: boolean;
  /** ISO 8601. Present after a pause: when the job ends at the latest. */
  expiresAt?: string;
};

/** What pausing a held job writes down. */
export type DeepJobOwnerStop = {
  jobId: string;
  leaseToken: string;
  pauseId: string;
  maxHours: number;
};
