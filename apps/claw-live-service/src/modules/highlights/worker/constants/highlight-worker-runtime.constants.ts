/** The wait for the database role and the gateway at boot: bounded, then the process exits. */
export const HIGHLIGHT_WORKER_READY_INTERVAL_MS = 3_000;
export const HIGHLIGHT_WORKER_READY_ATTEMPTS = 200;
/** Say why it is still waiting about once a minute, not every attempt. */
export const HIGHLIGHT_WORKER_READY_LOG_EVERY = 20;
/** The engine's timers do not hold the process open, and the worker has no server that would. */
export const HIGHLIGHT_WORKER_KEEP_ALIVE_MS = 60_000;
