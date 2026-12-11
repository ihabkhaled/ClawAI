/** Stored in the thread of a lab run the service had to abandon because it was restarting. */
export const RUN_INTERRUPTED_MESSAGE =
  'This run was interrupted because the service restarted. It was not run again. Send it again if you still need the answer.';

/** How often a replica says its running lab runs are still alive. */
export const BACKGROUND_RUN_HEARTBEAT_MS = 15_000;
/** A run unheard of for this long belongs to a process that died: eight missed beats. */
export const BACKGROUND_RUN_STALE_MS = 2 * 60_000;
/** How often each replica looks for such runs. */
export const BACKGROUND_RUN_SWEEP_MS = 60_000;
/** The most runs one sweep reports. */
export const BACKGROUND_RUN_SWEEP_BATCH = 20;
/** A thread that still cannot be written this long after its run started is given up on. */
export const BACKGROUND_RUN_GIVE_UP_MS = 24 * 60 * 60 * 1000;
