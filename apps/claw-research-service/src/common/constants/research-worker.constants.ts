/** Longest wait between two heartbeats; the health check allows 6 missed ones. */
// invariant(wire): well below the 60 s the compose health check tolerates; not a business number.
export const RESEARCH_WORKER_HEARTBEAT_MS = 10_000;

/** The key the job worker refreshes on every good tick; research-service `/health` reads it for the status page. */
export const RESEARCH_WORKER_ALIVE_KEY = 'research:deep-worker:alive';
// invariant(wire): longer than three missed ticks at the slowest tick the setting allows, so a slow tick is not an outage; shorter than a human would call "gone".
export const RESEARCH_WORKER_ALIVE_TTL_SECONDS = 90;
// invariant(provider-limit): a Redis that does not answer in this long is treated as "not measured", never as a dead worker.
export const RESEARCH_WORKER_ALIVE_REDIS_TIMEOUT_MS = 1500;
