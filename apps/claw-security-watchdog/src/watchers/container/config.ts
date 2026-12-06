import { loadHostCollectorDir } from '../host/config';
import {
  DEFAULT_BACKEND_COMPOSE_SERVICES,
  DEFAULT_KNOWN_COMPOSE_SERVICES,
  DEFAULT_ROOT_ALLOWED_COMPOSE_SERVICES,
} from './known-services';

/** Configuration for the container watcher; every value is overridable by env for prod, dev and tests. */
export interface ContainerWatcherConfig {
  /** Directory the host collector writes `docker.json` into (`WATCHDOG_HOST_COLLECTOR_DIR`). */
  collectorDir: string;
  /** How often to read the snapshot. Env `WATCHDOG_CONTAINER_INTERVAL_MS`, default 20000. */
  pollIntervalMs: number;

  /** Every compose service this watcher expects to see. Anything else is 'unknown-container'. */
  knownComposeServices: ReadonlySet<string>;
  /** Our own backend images (root-process and image-origin checks apply only here). */
  backendComposeServices: ReadonlySet<string>;
  /** Backend services allowed to run as root (their entrypoints drop privileges themselves). */
  rootAllowedComposeServices: ReadonlySet<string>;
  /** Services allowed to be privileged / use host networking / mount sensitive host paths. Empty by default. */
  privilegedAllowedComposeServices: ReadonlySet<string>;
  hostNetworkAllowedComposeServices: ReadonlySet<string>;
  sensitiveMountAllowedComposeServices: ReadonlySet<string>;
  /** A backend image's repository name (last path segment) must start with one of these. */
  expectedBackendImagePrefixes: readonly string[];

  /** Crash-loop: this many restarts within `crashLoopWindowMs` trips the detector. */
  crashLoopRestartThreshold: number;
  crashLoopWindowMs: number;
  /** A known container absent from this many consecutive new snapshots is 'container-missing'. */
  missingSnapshotsThreshold: number;
}

function envList(name: string, fallback: string[]): string[] {
  // eslint-disable-next-line security/detect-object-injection -- `name` is a literal key from this file's call sites.
  const raw = process.env[name];
  if (!raw) return fallback;
  return raw
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean);
}

function envInt(name: string, fallback: number): number {
  // eslint-disable-next-line security/detect-object-injection -- `name` is a literal key from this file's call sites.
  const raw = process.env[name];
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) ? parsed : fallback;
}

export function loadContainerWatcherConfig(): ContainerWatcherConfig {
  return {
    collectorDir: loadHostCollectorDir(),
    pollIntervalMs: envInt('WATCHDOG_CONTAINER_INTERVAL_MS', 20_000),

    knownComposeServices: new Set([
      ...DEFAULT_KNOWN_COMPOSE_SERVICES,
      ...envList('WATCHDOG_EXTRA_KNOWN_CONTAINERS', []),
    ]),
    backendComposeServices: new Set(DEFAULT_BACKEND_COMPOSE_SERVICES),
    rootAllowedComposeServices: new Set([
      ...DEFAULT_ROOT_ALLOWED_COMPOSE_SERVICES,
      ...envList('WATCHDOG_EXTRA_ROOT_ALLOWED_CONTAINERS', []),
    ]),
    privilegedAllowedComposeServices: new Set(envList('WATCHDOG_EXTRA_PRIVILEGED_CONTAINERS', [])),
    hostNetworkAllowedComposeServices: new Set(
      envList('WATCHDOG_EXTRA_HOST_NETWORK_CONTAINERS', []),
    ),
    sensitiveMountAllowedComposeServices: new Set(
      envList('WATCHDOG_EXTRA_SENSITIVE_MOUNT_CONTAINERS', []),
    ),
    expectedBackendImagePrefixes: envList('WATCHDOG_EXPECTED_BACKEND_IMAGE_PREFIXES', ['claw']),

    crashLoopRestartThreshold: envInt('WATCHDOG_CONTAINER_CRASH_LOOP_THRESHOLD', 3),
    crashLoopWindowMs: envInt('WATCHDOG_CONTAINER_CRASH_LOOP_WINDOW_MS', 5 * 60_000),
    missingSnapshotsThreshold: envInt('WATCHDOG_CONTAINER_MISSING_SNAPSHOTS', 3),
  };
}
