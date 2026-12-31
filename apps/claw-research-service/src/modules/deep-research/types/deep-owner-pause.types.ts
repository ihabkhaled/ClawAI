import type { DeepJobPlanState } from './deep-research.types';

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
  /** Present while the owner may point the rest of the job at something else: what it still has at most. */
  redirect?: DeepJobRemaining;
};

/** The revised estimate of a paused job: the most its accepted limits still allow. The money left is in `money`. */
export type DeepJobRemaining = { searches: number; pages: number; minutes: number };

/** A new focus for the rest of the job, with the plan state that makes it plan again. */
export type DeepJobRedirect = { focus: string; planState: DeepJobPlanState };

/** What pausing a held job writes down. */
export type DeepJobOwnerStop = {
  jobId: string;
  leaseToken: string;
  pauseId: string;
  maxHours: number;
};
