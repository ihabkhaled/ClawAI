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
  };
}
