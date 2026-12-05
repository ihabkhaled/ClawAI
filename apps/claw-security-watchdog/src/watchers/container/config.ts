import {
  DEFAULT_BACKEND_COMPOSE_SERVICES,
  DEFAULT_KNOWN_COMPOSE_SERVICES,
  DEFAULT_ROOT_ALLOWED_COMPOSE_SERVICES,
} from './known-services';

/**
 * Configuration for the container/service watcher. Every threshold is
 * overridable via env var so the same code runs in prod, dev and tests.
 */
export interface ContainerWatcherConfig {
  /** How often to poll Docker. Env `WATCHDOG_CONTAINER_INTERVAL_MS`, default 20000. */
  pollIntervalMs: number;

  /** Every compose service this watcher expects to see. Anything else is 'unknown-container'. */
  knownComposeServices: ReadonlySet<string>;
  /** Subset of `knownComposeServices` that are our own backend images (root-process check applies only here). */
  backendComposeServices: ReadonlySet<string>;
  /** Backend services allowed to run as root (their entrypoints drop privileges themselves). */
  rootAllowedComposeServices: ReadonlySet<string>;

  /** Crash-loop: this many restarts within `crashLoopWindowMs` trips the detector. */
  crashLoopRestartThreshold: number;
  crashLoopWindowMs: number;

  /** Resource-spike baseline: samples needed before a container has a baseline at all. */
  resourceBaselineMinSamples: number;
  /** Resource-spike baseline: rolling window length (older samples are dropped). */
  resourceBaselineMaxSamples: number;
  /** A reading past `mean + N * stddev` (and past the absolute floor below) is a spike. */
  resourceSpikeStddevMultiplier: number;
  /** Absolute floor below which a CPU reading is never flagged, however it compares to baseline (idle noise). */
  resourceSpikeMinCpuPercent: number;
  /** Absolute floor below which a memory reading is never flagged (bytes). */
  resourceSpikeMinMemBytes: number;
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

export function loadContainerWatcherConfig(): ContainerWatcherConfig {
  const extraKnown = envList('WATCHDOG_EXTRA_KNOWN_CONTAINERS', []);
  const extraRootAllowed = envList('WATCHDOG_EXTRA_ROOT_ALLOWED_CONTAINERS', []);

  return {
    pollIntervalMs: envInt('WATCHDOG_CONTAINER_INTERVAL_MS', 20_000),

    knownComposeServices: new Set([...DEFAULT_KNOWN_COMPOSE_SERVICES, ...extraKnown]),
    backendComposeServices: new Set(DEFAULT_BACKEND_COMPOSE_SERVICES),
    rootAllowedComposeServices: new Set([
      ...DEFAULT_ROOT_ALLOWED_COMPOSE_SERVICES,
      ...extraRootAllowed,
    ]),

    crashLoopRestartThreshold: envInt('WATCHDOG_CONTAINER_CRASH_LOOP_THRESHOLD', 3),
    crashLoopWindowMs: envInt('WATCHDOG_CONTAINER_CRASH_LOOP_WINDOW_MS', 5 * 60_000),

    resourceBaselineMinSamples: envInt('WATCHDOG_CONTAINER_BASELINE_MIN_SAMPLES', 5),
    resourceBaselineMaxSamples: envInt('WATCHDOG_CONTAINER_BASELINE_MAX_SAMPLES', 30),
    resourceSpikeStddevMultiplier: envFloat('WATCHDOG_CONTAINER_SPIKE_STDDEV_MULTIPLIER', 4),
    resourceSpikeMinCpuPercent: envFloat('WATCHDOG_CONTAINER_SPIKE_MIN_CPU_PERCENT', 50),
    resourceSpikeMinMemBytes: envInt('WATCHDOG_CONTAINER_SPIKE_MIN_MEM_BYTES', 256 * 1024 * 1024),
  };
}
