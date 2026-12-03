// Mirrors workspace/constants/sync-cadence.constants.ts's orphan-recovery
// cadence — same rationale, applied to chain runs instead of sync runs.
export const CHAIN_ORPHAN_RUN_RECOVERY_CRON = '*/90 * * * * *';
export const CHAIN_ORPHAN_RUN_MAX_AGE_MS = 15 * 60 * 1000;

// How long a run/resume request waits before it answers with the RUNNING view and lets the run finish on its
// own. Must stay under the browser client's 30 s timeout (and nginx's), or a long valid run reads as a failure.
export const CHAIN_RUN_RESPONSE_WAIT_MS = 20_000;
// A running chain touches its run row this often, so the orphan sweep judges silence, not age.
export const CHAIN_RUN_HEARTBEAT_MS = 60_000;
// Stored on a run whose own bookkeeping failed. Fixed text: the cause goes to the log, not to the user.
export const CHAIN_RUN_ABORTED_MESSAGE = 'chain run stopped unexpectedly';
