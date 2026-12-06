/** Mapped from the service's per-domain heartbeat `state` (see `utilities/watchdog-heartbeat.utility.ts`):
 * ACTIVE = the watcher reported a fresh heartbeat; IDLE = it is alive but has no input to watch (a feed
 * not wired, a source not configured); SILENCED = it stopped reporting or never started. UNKNOWN is a domain
 * the server did not mention at all, which is never shown as healthy. */
export enum WatchdogHeartbeatStatus {
  ACTIVE = 'ACTIVE',
  IDLE = 'IDLE',
  SILENCED = 'SILENCED',
  UNKNOWN = 'UNKNOWN',
}
