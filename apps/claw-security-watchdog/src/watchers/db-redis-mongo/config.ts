/**
 * Default configuration for the Redis/Mongo exposure-and-abuse watcher.
 * Every threshold is overridable via env var, same pattern as
 * `watchers/log/config.ts`.
 */
export interface DbRedisMongoWatcherConfig {
  /** How often `start()` polls both data sources. */
  pollIntervalMs: number;

  redis: {
    /** Command names (upper-case) considered risky/destructive. */
    riskyCommands: string[];
    /** Address prefixes considered "expected" clients (docker-internal net, localhost). */
    knownInternalClientAddrPrefixes: string[];
    /** N+ unauthenticated attempts from one source within the window trips 'suspicious'. */
    unauthenticatedAttemptBurstThreshold: number;
    unauthenticatedAttemptBurstWindowMs: number;
    /** Memory-spike detection: current vs previous poll's used-memory growth. */
    memorySpikeMultiplier: number;
    memorySpikeMinBytes: number;
    /** Key-count-spike detection: current vs previous poll's key-count growth. */
    keyCountSpikeMultiplier: number;
    keyCountSpikeMinCount: number;
  };

  mongo: {
    /** Database names treated as Mongo admin databases. */
    adminDbNames: string[];
    /** Address prefixes considered "expected" clients for admin-db access. */
    knownInternalClientAddrPrefixes: string[];
    /** N+ auth failures from one source within the window trips 'suspicious'. */
    authFailureBurstThreshold: number;
    authFailureBurstWindowMs: number;
    /** A single read/write touching this many documents or more is "unusually large". */
    bulkOperationDocumentThreshold: number;
  };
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

export function loadDbRedisMongoWatcherConfig(): DbRedisMongoWatcherConfig {
  return {
    pollIntervalMs: envInt('WATCHDOG_DB_POLL_INTERVAL_MS', 15_000),

    redis: {
      riskyCommands: envList('WATCHDOG_REDIS_RISKY_COMMANDS', [
        'CONFIG',
        'FLUSHALL',
        'FLUSHDB',
        'SHUTDOWN',
        'DEBUG',
        'MONITOR',
        'SCRIPT',
        'MODULE',
        'REPLICAOF',
        'SLAVEOF',
        'CLUSTER',
        'SAVE',
        'BGSAVE',
        'BGREWRITEAOF',
        'SWAPDB',
        'ACL',
        'KEYS',
      ]),
      knownInternalClientAddrPrefixes: envList('WATCHDOG_REDIS_INTERNAL_CLIENT_PREFIXES', [
        '127.0.0.1',
        '::1',
        '172.',
        '10.',
      ]),
      unauthenticatedAttemptBurstThreshold: envInt('WATCHDOG_REDIS_UNAUTH_BURST_THRESHOLD', 3),
      unauthenticatedAttemptBurstWindowMs: envInt('WATCHDOG_REDIS_UNAUTH_BURST_WINDOW_MS', 60_000),
      memorySpikeMultiplier: envFloat('WATCHDOG_REDIS_MEMORY_SPIKE_MULTIPLIER', 3),
      memorySpikeMinBytes: envInt('WATCHDOG_REDIS_MEMORY_SPIKE_MIN_BYTES', 50 * 1024 * 1024),
      keyCountSpikeMultiplier: envFloat('WATCHDOG_REDIS_KEYCOUNT_SPIKE_MULTIPLIER', 3),
      keyCountSpikeMinCount: envInt('WATCHDOG_REDIS_KEYCOUNT_SPIKE_MIN_COUNT', 10_000),
    },

    mongo: {
      adminDbNames: envList('WATCHDOG_MONGO_ADMIN_DB_NAMES', ['admin', 'config', 'local']),
      knownInternalClientAddrPrefixes: envList('WATCHDOG_MONGO_INTERNAL_CLIENT_PREFIXES', [
        '127.0.0.1',
        '::1',
        '172.',
        '10.',
      ]),
      authFailureBurstThreshold: envInt('WATCHDOG_MONGO_AUTH_FAILURE_BURST_THRESHOLD', 5),
      authFailureBurstWindowMs: envInt('WATCHDOG_MONGO_AUTH_FAILURE_BURST_WINDOW_MS', 60_000),
      bulkOperationDocumentThreshold: envInt('WATCHDOG_MONGO_BULK_OP_DOC_THRESHOLD', 10_000),
    },
  };
}

export interface DbTargetsConfig {
  /** `WATCHDOG_REDIS_URL`: `redis://watchdog_monitor:<password>@redis:6379` (ACL user, no key access). */
  redisUrl: string | null;
  /** `WATCHDOG_MONGO_TARGETS_URL`: comma-separated mongodb:// URLs of `clusterMonitor` users. */
  mongoUrls: string[];
}

/** Reads where the Redis and Mongo monitoring users connect; unset means "not configured". */
export function loadDbTargetsConfig(
  env: Record<string, string | undefined> = process.env,
): DbTargetsConfig {
  const redisUrl = (env['WATCHDOG_REDIS_URL'] ?? '').trim();
  return {
    redisUrl: redisUrl === '' ? null : redisUrl,
    mongoUrls: (env['WATCHDOG_MONGO_TARGETS_URL'] ?? '')
      .split(',')
      .map((entry) => entry.trim())
      .filter(Boolean),
  };
}
