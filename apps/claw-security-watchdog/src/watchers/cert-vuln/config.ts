/**
 * Default configuration for the cert + dependency-vulnerability watcher.
 * Every value is overridable via env var, matching the convention the
 * `watchers/log` module already uses (`src/watchers/log/config.ts`).
 */
export interface CertVulnWatcherConfig {
  /** Domains whose TLS certificate expiry is checked. */
  monitoredDomains: string[];
  /** How often the cert-expiry sweep runs across every monitored domain. */
  certCheckIntervalMs: number;
  /** How often the dependency/vulnerability scan runs. */
  vulnScanIntervalMs: number;
  /**
   * How far back to look for 'suspicious'/'confirmed-threat' events from
   * other domains when deciding whether a new vuln finding correlates with
   * active exploitation.
   */
  exploitCorrelationWindowMs: number;
}

function envList(name: string, fallback: string[]): string[] {
  // `name` is always a literal env-var key passed by this function's call sites below, never
  // request/user input.
  // eslint-disable-next-line security/detect-object-injection
  const raw = process.env[name];
  if (!raw) return fallback;
  return raw
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean);
}

function envInt(name: string, fallback: number): number {
  // `name` is always a literal env-var key passed by this function's call sites below, never
  // request/user input.
  // eslint-disable-next-line security/detect-object-injection
  const raw = process.env[name];
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) ? parsed : fallback;
}

export function loadCertVulnWatcherConfig(): CertVulnWatcherConfig {
  return {
    monitoredDomains: envList('WATCHDOG_MONITORED_DOMAINS', []),
    certCheckIntervalMs: envInt('WATCHDOG_CERT_CHECK_INTERVAL_MS', 6 * 60 * 60 * 1000),
    vulnScanIntervalMs: envInt('WATCHDOG_VULN_SCAN_INTERVAL_MS', 24 * 60 * 60 * 1000),
    exploitCorrelationWindowMs: envInt('WATCHDOG_EXPLOIT_CORRELATION_WINDOW_MS', 60 * 60 * 1000),
  };
}
