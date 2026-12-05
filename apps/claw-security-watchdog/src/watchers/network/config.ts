/**
 * Default configuration for the network/firewall watcher. Every value is overridable via env
 * var, same convention as `watchers/mcp/config.ts` and `watchers/log/config.ts` — this is the
 * one place in this watcher that reads `process.env` (backend baseline: no `process.env` outside
 * a dedicated config reader).
 */
export interface NetworkWatcherConfig {
  /** How often to run a full check (ports + fail2ban + outbound). */
  intervalMs: number;

  /** Combined new-ban count across every fail2ban jail, since the previous check, that counts as a spike. */
  banSpikeThreshold: number;

  /** Container names whose outbound connections are sampled every check. */
  monitoredContainers: string[];
}

/**
 * Internal-only services (`context/service-catalog.md`) most likely to be used as a pivot point
 * for data exfiltration or C2 if one of them were compromised; none of these should ever reach
 * the public internet directly (see `allowed-egress.config.ts`).
 */
const DEFAULT_MONITORED_CONTAINERS: readonly string[] = [
  'claw-chat-service',
  'claw-routing-service',
  'claw-memory-service',
  'claw-file-service',
  'claw-audit-service',
  'claw-ollama-service',
  'claw-client-logs-service',
  'highlight-worker',
];

function envInt(name: string, fallback: number): number {
  // `name` is always a literal env-var key passed by this function's call sites below, never
  // request/user input.
  // eslint-disable-next-line security/detect-object-injection
  const raw = process.env[name];
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function envList(name: string, fallback: readonly string[]): string[] {
  // `name` is always a literal env-var key passed by this function's call sites below, never
  // request/user input.
  // eslint-disable-next-line security/detect-object-injection
  const raw = process.env[name];
  if (!raw) return [...fallback];
  return raw
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean);
}

export function loadNetworkWatcherConfig(): NetworkWatcherConfig {
  return {
    intervalMs: envInt('WATCHDOG_NETWORK_INTERVAL_MS', 30_000),
    banSpikeThreshold: envInt('WATCHDOG_NETWORK_BAN_SPIKE_THRESHOLD', 10),
    monitoredContainers: envList(
      'WATCHDOG_NETWORK_MONITORED_CONTAINERS',
      DEFAULT_MONITORED_CONTAINERS,
    ),
  };
}
