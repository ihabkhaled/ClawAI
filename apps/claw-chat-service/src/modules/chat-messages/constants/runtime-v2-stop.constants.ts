/**
 * Stop on a Runtime V2 run. The run's paid model call is registered with the
 * same `StreamCancellationService` the web Stop uses, under its own key, so a
 * Stop reaches whichever replica holds the call. The prefix keeps the key apart
 * from a web thread's or a Compare lane's.
 */
export const RUNTIME_V2_STOP_KEY_PREFIX = 'runtime-v2:';

/** Internal only: a stopped run already has its `run.cancelled` event, so no client reads this. */
export const RUNTIME_V2_RUN_STOPPED_CODE = 'RUNTIME_RUN_STOPPED';

export const RUNTIME_V2_RUN_STOPPED_MESSAGE = 'The run was stopped';

/** A journal cursor past any real sequence: a read from here answers only whether the run has ended. */
export const RUNTIME_V2_END_OF_JOURNAL_CURSOR = 2_000_000_000;
