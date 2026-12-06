/** Where the root host collector writes its JSON snapshots (read-only mount in the container). */
export const DEFAULT_HOST_COLLECTOR_DIR = '/host-collector';
/** A snapshot older than this is stale: the watcher goes idle instead of claiming "all fine". */
export const COLLECTOR_STALE_AFTER_MS = 120_000;

function envInt(name: string, fallback: number): number {
  // eslint-disable-next-line security/detect-object-injection -- `name` is a literal key from this file's call sites.
  const raw = process.env[name];
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

/** `WATCHDOG_HOST_COLLECTOR_DIR`, default `/host-collector`. */
export function loadHostCollectorDir(): string {
  const raw = process.env['WATCHDOG_HOST_COLLECTOR_DIR'];
  return raw && raw.trim() !== '' ? raw.trim() : DEFAULT_HOST_COLLECTOR_DIR;
}

export interface HostWatcherConfig {
  collectorDir: string;
  pollIntervalMs: number;
  diskMediumPercent: number;
  diskHighPercent: number;
  memoryPercent: number;
  /** The 5-minute load average must exceed `cpuCount * loadPerCpuFactor`. */
  loadPerCpuFactor: number;
  /** Cap for the remembered `user@source` login set. */
  maxKnownLoginSources: number;
}

export function loadHostWatcherConfig(): HostWatcherConfig {
  return {
    collectorDir: loadHostCollectorDir(),
    pollIntervalMs: envInt('WATCHDOG_HOST_INTERVAL_MS', 30_000),
    diskMediumPercent: envInt('WATCHDOG_HOST_DISK_MEDIUM_PERCENT', 85),
    diskHighPercent: envInt('WATCHDOG_HOST_DISK_HIGH_PERCENT', 95),
    memoryPercent: envInt('WATCHDOG_HOST_MEMORY_PERCENT', 90),
    loadPerCpuFactor: envInt('WATCHDOG_HOST_LOAD_PER_CPU', 2),
    maxKnownLoginSources: envInt('WATCHDOG_HOST_MAX_LOGIN_SOURCES', 500),
  };
}
