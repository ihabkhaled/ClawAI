/**
 * Default configuration for the log watcher. Every path/threshold is
 * overridable via env var so this runs the same way in a container (reading
 * the bind-mounted nginx logs, see docs/08-runtime-devops/nginx-reference.md)
 * and in a dev/test environment.
 */
export interface LogWatcherConfig {
  /** Application log file(s) (pino JSON lines), e.g. this service's own stdout log file. */
  appLogPaths: string[];
  /** nginx access log, `claw_edge`/`claw_media`/`claw_oauth`/`claw_plugin_oauth` formats all start the same way. */
  nginxAccessLogPaths: string[];
  /** nginx error log. */
  nginxErrorLogPaths: string[];
  /** OS auth log (sshd, sudo), e.g. /var/log/auth.log (Debian/Ubuntu) or /var/log/secure (RHEL). */
  osAuthLogPaths: string[];

  /** Auth-failure burst detection: N failures from one source within the window trips 'suspicious'. */
  authFailureBurstThreshold: number;
  authFailureBurstWindowMs: number;

  /** Host-auth detectors (sshd/sudo/account/cron lines of the OS auth log). */
  /** Users allowed to log in over ssh; a successful login by anyone else is a confirmed threat. */
  authAllowedSshUsers: string[];
  /** Users expected to use sudo/su; defaults to the ssh list. */
  authAllowedSudoUsers: string[];
  /** One event per distinct (kind, user, source) per this window. */
  authDedupeWindowMs: number;
  /** Sudo authentication failures by one user within the window trip 'suspicious'. */
  authSudoFailureThreshold: number;
  authSudoFailureWindowMs: number;
  /** After a first-ever start (no persisted baseline), new ssh sources of allowed users are learned silently this long. */
  authLearnWindowMs: number;
  /** Cap on remembered `user@source` ssh logins (oldest dropped first). */
  authMaxKnownSources: number;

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

  /** The paths a `POST` signs in on: the failed, flooded and succeeded sign-in checks read these. */
  loginPaths: string[];

  /** `path-sweep`: this many different missing paths from one address within the window. */
  pathSweepThreshold: number;
  pathSweepWindowMs: number;
  /** `slow-scan`: this many different scanner paths within the window, spread over at least the span. */
  slowScanThreshold: number;
  slowScanWindowMs: number;
  slowScanMinSpanMs: number;
  /** How long an address counts as "attacked recently" (success and large-response detectors). */
  attackMemoryMs: number;
  /** An API response at least this big, to an address that attacked recently, is reported. */
  largeResponseBytes: number;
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

/** Where this product signs in (auth.controller.ts, `location = /api/v1/auth/login` in nginx). */
const DEFAULT_LOGIN_PATHS = ['/api/v1/auth/login'];

export function loadLogWatcherConfig(): LogWatcherConfig {
  const loginPaths = envList('WATCHDOG_LOGIN_PATHS', DEFAULT_LOGIN_PATHS);
  const authAllowedSshUsers = envList('WATCHDOG_AUTH_ALLOWED_SSH_USERS', ['ihabkhaled', 'deploy']);
  return {
    appLogPaths: envList('WATCHDOG_APP_LOG_PATHS', []),
    nginxAccessLogPaths: envList('WATCHDOG_NGINX_ACCESS_LOG_PATHS', ['/var/log/nginx/access.log']),
    nginxErrorLogPaths: envList('WATCHDOG_NGINX_ERROR_LOG_PATHS', ['/var/log/nginx/error.log']),
    osAuthLogPaths: envList('WATCHDOG_OS_AUTH_LOG_PATHS', ['/var/log/auth.log']),

    authFailureBurstThreshold: envInt('WATCHDOG_AUTH_FAILURE_BURST_THRESHOLD', 5),
    authFailureBurstWindowMs: envInt('WATCHDOG_AUTH_FAILURE_BURST_WINDOW_MS', 60_000),

    authAllowedSshUsers,
    authAllowedSudoUsers: envList('WATCHDOG_AUTH_ALLOWED_SUDO_USERS', authAllowedSshUsers),
    authDedupeWindowMs: envInt('WATCHDOG_AUTH_DEDUPE_WINDOW_MS', 600_000),
    authSudoFailureThreshold: envInt('WATCHDOG_AUTH_SUDO_FAILURE_THRESHOLD', 3),
    authSudoFailureWindowMs: envInt('WATCHDOG_AUTH_SUDO_FAILURE_WINDOW_MS', 300_000),
    authLearnWindowMs: envInt('WATCHDOG_AUTH_LEARN_WINDOW_MS', 3_600_000),
    authMaxKnownSources: envInt('WATCHDOG_AUTH_MAX_KNOWN_SOURCES', 500),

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

    // A value that lists nothing must not switch the sign-in checks off.
    loginPaths: loginPaths.length > 0 ? loginPaths : DEFAULT_LOGIN_PATHS,

    pathSweepThreshold: envInt('WATCHDOG_PATH_SWEEP_THRESHOLD', 20),
    pathSweepWindowMs: envInt('WATCHDOG_PATH_SWEEP_WINDOW_MS', 5 * 60_000),
    slowScanThreshold: envInt('WATCHDOG_SLOW_SCAN_THRESHOLD', 5),
    slowScanWindowMs: envInt('WATCHDOG_SLOW_SCAN_WINDOW_MS', 24 * 3_600_000),
    slowScanMinSpanMs: envInt('WATCHDOG_SLOW_SCAN_MIN_SPAN_MS', 3_600_000),
    attackMemoryMs: envInt('WATCHDOG_ATTACK_MEMORY_MS', 15 * 60_000),
    largeResponseBytes: envInt('WATCHDOG_LARGE_RESPONSE_BYTES', 1_048_576),
  };
}
