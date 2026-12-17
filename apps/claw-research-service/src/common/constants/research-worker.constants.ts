/** Longest wait between two heartbeats; the health check allows 6 missed ones. */
// invariant(wire): well below the 60 s the compose health check tolerates; not a business number.
export const RESEARCH_WORKER_HEARTBEAT_MS = 10_000;
