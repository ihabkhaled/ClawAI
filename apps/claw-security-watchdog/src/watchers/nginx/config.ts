import path from 'node:path';

/**
 * Default configuration for the nginx watcher. Every path/threshold is overridable via env var
 * — this is the ONLY file in this watcher that reads `process.env` (backend-service-baseline).
 *
 * Path defaults follow real facts from this repo, not guesses:
 *  - the running container is `claw-nginx`, reading `/etc/nginx/nginx.conf` and
 *    `/etc/nginx/claw/locations.conf` (`docs/08-runtime-devops/nginx-reference.md`).
 *  - the "committed" (source-of-truth) copies live at `infra/nginx/nginx.conf` and
 *    `infra/nginx/locations.conf` on the box the stack deploys from, `/srv/clawai`
 *    (`project_prod_deploy_root`).
 *  - the TLS leaf nginx serves is bind-mounted into the container at
 *    `/etc/nginx/certs/claw.crt` (same reference doc); this watcher expects the same
 *    certs directory to be mounted read-only into its own container at that path.
 *  - `/api/v1/internal/` and `/api/v1/llamacpp/internal/` are the documented
 *    internal-only route prefixes that must always answer 404 at the edge
 *    (`infra/nginx/locations.conf`, rule 73).
 */
export interface NginxWatcherConfig {
  /** Container nginx runs in (informational; the watchdog has no docker CLI). */
  nginxContainerName: string;
  /**
   * Files the running nginx actually serves, as mounted into this container. `null` = no
   * running-side source configured: drift is reported idle, never fabricated.
   */
  runningNginxConfPath: string | null;
  runningLocationsConfPath: string | null;
  /** Paths read on the host/deploy-root checkout (the "committed", source-of-truth config). */
  committedNginxConfPath: string;
  committedLocationsConfPath: string;
  /** Minimum time between two drift checks triggered back-to-back by the file watcher. */
  configDriftDebounceMs: number;
  /** Consecutive drift detections on the same file before escalating 'suspicious' to 'confirmed-threat'. */
  configDriftConfirmAfterChecks: number;

  /** nginx access log(s) to tail for traffic-anomaly detection. */
  nginxAccessLogPaths: string[];
  /** How often to read new access-log lines and evaluate traffic stats. */
  trafficCheckIntervalMs: number;
  /** Sliding window used for the per-source request-rate and error-rate counts. */
  trafficWindowMs: number;
  /** Rolling baseline window a recent window's request count is compared against. */
  trafficBaselineWindowMs: number;
  /** A source clearing this many requests within `trafficWindowMs` is a candidate spike regardless of baseline. */
  trafficSpikeAbsoluteThreshold: number;
  /** A source's recent rate must also be at least this multiple of its own baseline rate. */
  trafficSpikeMultiplier: number;
  /** Minimum requests from a source within the window before its error rate is evaluated at all. */
  errorRateMinCount: number;
  /** Fraction (0-1) of a source's requests in the window that are 4xx/5xx to count as an anomaly. */
  errorRateThresholdRatio: number;
  /** Path prefixes that must never be reachable from the edge; any non-404 response is a leak. */
  internalOnlyPathPrefixes: string[];

  /** Certificate file whose presence/expiry this watcher checks as part of nginx config health. */
  tlsCertPath: string;
  /** A certificate expiring within this many days produces a 'suspicious' finding. */
  tlsExpiryWarningDays: number;
  /** How often to re-check the TLS certificate. */
  tlsCheckIntervalMs: number;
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
    .filter((entry) => entry.length > 0);
}

function envString(name: string, fallback: string): string {
  // `name` is always a literal env-var key passed by this function's call sites below, never
  // request/user input.
  // eslint-disable-next-line security/detect-object-injection
  const raw = process.env[name];
  return raw && raw.trim().length > 0 ? raw : fallback;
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

function envFloat(name: string, fallback: number): number {
  // `name` is always a literal env-var key passed by this function's call sites below, never
  // request/user input.
  // eslint-disable-next-line security/detect-object-injection
  const raw = process.env[name];
  if (!raw) return fallback;
  const parsed = Number.parseFloat(raw);
  return Number.isFinite(parsed) ? parsed : fallback;
}

/** An explicit file path, else `<dir>/<fileName>` when the dir env is set, else `null` (not configured). */
function optionalPath(name: string, dir: string | null, fileName: string): string | null {
  // eslint-disable-next-line security/detect-object-injection
  const raw = process.env[name];
  if (raw && raw.trim().length > 0) return raw;
  return dir ? path.posix.join(dir, fileName) : null;
}

export function loadNginxWatcherConfig(): NginxWatcherConfig {
  const committedDir = envString('WATCHDOG_NGINX_COMMITTED_CONFIG_DIR', '/srv/clawai/infra/nginx');
  const runningRaw = process.env['WATCHDOG_NGINX_RUNNING_CONFIG_DIR'];
  const runningDir = runningRaw && runningRaw.trim().length > 0 ? runningRaw : null;
  return {
    nginxContainerName: envString('WATCHDOG_NGINX_CONTAINER_NAME', 'claw-nginx'),
    runningNginxConfPath: optionalPath(
      'WATCHDOG_NGINX_RUNNING_NGINX_CONF_PATH',
      runningDir,
      'nginx.conf',
    ),
    runningLocationsConfPath: optionalPath(
      'WATCHDOG_NGINX_RUNNING_LOCATIONS_CONF_PATH',
      runningDir,
      'locations.conf',
    ),
    committedNginxConfPath: envString(
      'WATCHDOG_NGINX_COMMITTED_NGINX_CONF_PATH',
      path.posix.join(committedDir, 'nginx.conf'),
    ),
    committedLocationsConfPath: envString(
      'WATCHDOG_NGINX_COMMITTED_LOCATIONS_CONF_PATH',
      path.posix.join(committedDir, 'locations.conf'),
    ),
    configDriftDebounceMs: envInt('WATCHDOG_NGINX_CONFIG_DRIFT_DEBOUNCE_MS', 2_000),
    configDriftConfirmAfterChecks: envInt('WATCHDOG_NGINX_CONFIG_DRIFT_CONFIRM_AFTER_CHECKS', 2),

    nginxAccessLogPaths: envList('WATCHDOG_NGINX_ACCESS_LOG_PATHS', ['/var/log/nginx/access.log']),
    trafficCheckIntervalMs: envInt('WATCHDOG_NGINX_TRAFFIC_CHECK_INTERVAL_MS', 30_000),
    trafficWindowMs: envInt('WATCHDOG_NGINX_TRAFFIC_WINDOW_MS', 60_000),
    trafficBaselineWindowMs: envInt('WATCHDOG_NGINX_TRAFFIC_BASELINE_WINDOW_MS', 600_000),
    trafficSpikeAbsoluteThreshold: envInt('WATCHDOG_NGINX_TRAFFIC_SPIKE_ABSOLUTE_THRESHOLD', 200),
    trafficSpikeMultiplier: envFloat('WATCHDOG_NGINX_TRAFFIC_SPIKE_MULTIPLIER', 5),
    errorRateMinCount: envInt('WATCHDOG_NGINX_ERROR_RATE_MIN_COUNT', 20),
    errorRateThresholdRatio: envFloat('WATCHDOG_NGINX_ERROR_RATE_THRESHOLD_RATIO', 0.5),
    internalOnlyPathPrefixes: envList('WATCHDOG_NGINX_INTERNAL_ONLY_PATH_PREFIXES', [
      '/api/v1/internal/',
      '/api/v1/llamacpp/internal/',
    ]),

    tlsCertPath: envString('WATCHDOG_NGINX_TLS_CERT_PATH', '/etc/nginx/certs/claw.crt'),
    tlsExpiryWarningDays: envInt('WATCHDOG_NGINX_TLS_EXPIRY_WARNING_DAYS', 14),
    tlsCheckIntervalMs: envInt('WATCHDOG_NGINX_TLS_CHECK_INTERVAL_MS', 6 * 60 * 60_000),
  };
}
