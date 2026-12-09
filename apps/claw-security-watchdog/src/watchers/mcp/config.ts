/**
 * Default configuration for the MCP activity watcher. Every threshold is overridable via env var,
 * same convention as `watchers/log/config.ts`.
 */
export interface McpWatcherConfig {
  /** How often to pull new activity from the configured `McpActivitySource`. */
  pollIntervalMs: number;

  /** Probing detection: N connection failures from one source within the window trips 'suspicious'; 2x the threshold trips 'confirmed-threat'. */
  probingFailureThreshold: number;
  probingWindowMs: number;

  /** Extra host substrings (hostnames or IP literals) treated as unexpected/internal on top of the built-in private-range checks. */
  extraBlockedHostSubstrings: string[];

  /** Spike detection: more than this many tool calls from one server or one user inside the window. */
  spikeThreshold: number;
  spikeWindowMs: number;
  /** Denied or failed calls from one server or user inside the window. */
  deniedBurstThreshold: number;
  deniedBurstWindowMs: number;
  /** More than this many servers registered by one user inside `registrationWindowMs`. */
  registrationBurstThreshold: number;
  registrationWindowMs: number;
}

/** Where the live feed is read from. Unset URL or token means "not wired", reported as such. */
export interface McpFeedConfig {
  url: string | null;
  token: string | null;
  timeoutMs: number;
  /** A feed answer larger than this is refused, not parsed. */
  maxBytes: number;
  /** Rows per stream per request. */
  pageSize: number;
  /** At most this many requests per poll, so a large backlog drains over several polls. */
  maxPagesPerPoll: number;
  /** First read with no stored cursor only looks this far back. */
  initialLookbackMs: number;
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

export function loadMcpWatcherConfig(): McpWatcherConfig {
  return {
    pollIntervalMs: envInt('WATCHDOG_MCP_POLL_INTERVAL_MS', 5_000),
    probingFailureThreshold: envInt('WATCHDOG_MCP_PROBING_FAILURE_THRESHOLD', 5),
    probingWindowMs: envInt('WATCHDOG_MCP_PROBING_WINDOW_MS', 60_000),
    extraBlockedHostSubstrings: envList('WATCHDOG_MCP_EXTRA_BLOCKED_HOSTS', []),
    spikeThreshold: envInt('WATCHDOG_MCP_SPIKE_THRESHOLD', 60),
    spikeWindowMs: envInt('WATCHDOG_MCP_SPIKE_WINDOW_MS', 60_000),
    deniedBurstThreshold: envInt('WATCHDOG_MCP_DENIED_BURST_THRESHOLD', 10),
    deniedBurstWindowMs: envInt('WATCHDOG_MCP_DENIED_BURST_WINDOW_MS', 60_000),
    registrationBurstThreshold: envInt('WATCHDOG_MCP_REGISTRATION_BURST_THRESHOLD', 3),
    registrationWindowMs: envInt('WATCHDOG_MCP_REGISTRATION_WINDOW_MS', 600_000),
  };
}

function envText(name: string): string | null {
  // eslint-disable-next-line security/detect-object-injection
  const raw = process.env[name];
  return raw === undefined || raw.trim() === '' ? null : raw.trim();
}

export function loadMcpFeedConfig(): McpFeedConfig {
  return {
    url: envText('WATCHDOG_MCP_FEED_URL'),
    token: envText('INTER_SERVICE_AUTH_TOKEN'),
    timeoutMs: envInt('WATCHDOG_MCP_FEED_TIMEOUT_MS', 5_000),
    maxBytes: envInt('WATCHDOG_MCP_FEED_MAX_BYTES', 2_097_152),
    pageSize: envInt('WATCHDOG_MCP_FEED_PAGE_SIZE', 200),
    maxPagesPerPoll: envInt('WATCHDOG_MCP_FEED_MAX_PAGES', 5),
    initialLookbackMs: envInt('WATCHDOG_MCP_FEED_LOOKBACK_MS', 600_000),
  };
}
