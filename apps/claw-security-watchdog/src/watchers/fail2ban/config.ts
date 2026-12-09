/** Configuration of the fail2ban watcher. The one place in it that reads `process.env`. */
export interface Fail2banWatcherConfig {
  /** How often the events file is polled. */
  intervalMs: number;
  /** Events and action rows written one by one per poll; the rest of a burst is summarised. */
  maxIndividualPerPoll: number;
  /** An sshd ban of an address with at least this many failures counts as suspicious (medium). */
  sshdFailuresSuspicious: number;
}

function envInt(name: string, fallback: number): number {
  // eslint-disable-next-line security/detect-object-injection -- `name` is a literal key from this file's call sites.
  const raw = process.env[name];
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

export function loadFail2banWatcherConfig(): Fail2banWatcherConfig {
  return {
    intervalMs: envInt('WATCHDOG_FAIL2BAN_INTERVAL_MS', 5_000),
    maxIndividualPerPoll: envInt('WATCHDOG_FAIL2BAN_MAX_INDIVIDUAL_PER_POLL', 25),
    sshdFailuresSuspicious: envInt('WATCHDOG_FAIL2BAN_SSHD_FAILURES_SUSPICIOUS', 10),
  };
}
