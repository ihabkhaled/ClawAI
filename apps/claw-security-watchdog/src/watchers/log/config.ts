/**
 * Default configuration for the log watcher. Every path/threshold is
 * overridable via env var so this runs the same way in a container (reading
 * the bind-mounted nginx logs, see docs/08-runtime-devops/nginx-reference.md)
 * and in a dev/test environment.
 */
export interface LogWatcherConfig {
  /** Application log file(s) (pino JSON lines), e.g. this service's own stdout log file. */
  appLogPaths: string[];
  /** nginx access log, `claw_edge`/`claw_media`/`claw_oauth` formats all start the same way. */
  nginxAccessLogPaths: string[];
  /** nginx error log. */
  nginxErrorLogPaths: string[];
  /** OS auth log (sshd, sudo), e.g. /var/log/auth.log (Debian/Ubuntu) or /var/log/secure (RHEL). */
  osAuthLogPaths: string[];

  /** Auth-failure burst detection: N failures from one source within the window trips 'suspicious'. */
  authFailureBurstThreshold: number;
  authFailureBurstWindowMs: number;

  /** Error-rate spike detection: compares a short window's error count against a rolling baseline. */
  errorRateSpikeWindowMs: number;
  errorRateSpikeBaselineWindowMs: number;
  errorRateSpikeMinCount: number;
  errorRateSpikeMultiplier: number;

  /** Log-tamper detection: a gap this long between consecutive lines of the same file is suspicious. */
  tamperGapMs: number;

  /** Path prefixes considered admin/privileged routes for the unexpected-admin-access detector. */
  adminRoutePrefixes: string[];
  /** Paths under an admin prefix that every signed-in user owns (`/users/me/...`): a 401 there is a signed-out browser, not an attack. */
  adminRouteExemptPrefixes: string[];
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

function envFloat(name: string, fallback: number): number {
  // `name` is always a literal env-var key passed by this function's call sites below, never
  // request/user input.
  // eslint-disable-next-line security/detect-object-injection
  const raw = process.env[name];
  if (!raw) return fallback;
  const parsed = Number.parseFloat(raw);
  return Number.isFinite(parsed) ? parsed : fallback;
}

export function loadLogWatcherConfig(): LogWatcherConfig {
  return {
    appLogPaths: envList('WATCHDOG_APP_LOG_PATHS', []),
    nginxAccessLogPaths: envList('WATCHDOG_NGINX_ACCESS_LOG_PATHS', ['/var/log/nginx/access.log']),
    nginxErrorLogPaths: envList('WATCHDOG_NGINX_ERROR_LOG_PATHS', ['/var/log/nginx/error.log']),
    osAuthLogPaths: envList('WATCHDOG_OS_AUTH_LOG_PATHS', ['/var/log/auth.log']),

    authFailureBurstThreshold: envInt('WATCHDOG_AUTH_FAILURE_BURST_THRESHOLD', 5),
    authFailureBurstWindowMs: envInt('WATCHDOG_AUTH_FAILURE_BURST_WINDOW_MS', 60_000),

    errorRateSpikeWindowMs: envInt('WATCHDOG_ERROR_RATE_WINDOW_MS', 60_000),
    errorRateSpikeBaselineWindowMs: envInt('WATCHDOG_ERROR_RATE_BASELINE_WINDOW_MS', 600_000),
    errorRateSpikeMinCount: envInt('WATCHDOG_ERROR_RATE_MIN_COUNT', 10),
    errorRateSpikeMultiplier: envFloat('WATCHDOG_ERROR_RATE_MULTIPLIER', 3),

    tamperGapMs: envInt('WATCHDOG_TAMPER_GAP_MS', 15 * 60_000),

    adminRoutePrefixes: envList('WATCHDOG_ADMIN_ROUTE_PREFIXES', [
      '/api/v1/admin',
      '/api/v1/users',
      '/api/v1/audits',
      '/api/v1/plugins/admin',
      '/api/v1/highlights/admin',
    ]),
    adminRouteExemptPrefixes: envList('WATCHDOG_ADMIN_ROUTE_EXEMPT_PREFIXES', ['/api/v1/users/me']),
  };
}
