/** Derived in the browser from a domain's last-seen timestamp (see `utilities/watchdog-heartbeat.utility.ts`).
 * UNKNOWN is a domain the server has never reported a heartbeat for — distinct from DEAD (it reported once,
 * then stopped), because the operator needs to tell "never wired up" apart from "silently died". */
export enum WatchdogHeartbeatStatus {
  GREEN = 'GREEN',
  STALE = 'STALE',
  DEAD = 'DEAD',
  UNKNOWN = 'UNKNOWN',
}
