import { ContainerWatcher } from './watcher';

/** Holds the lazily-created singleton. A `const` wrapper so no `let` sits at module scope. */
const singleton: { watcher: ContainerWatcher | null } = { watcher: null };

/**
 * Starts the container watcher (idempotent). It reads `docker.json` from the host collector
 * directory every `WATCHDOG_CONTAINER_INTERVAL_MS` (default 20000 ms); the watchdog has no docker
 * socket.
 */
export function start(): void {
  singleton.watcher ??= new ContainerWatcher();
  singleton.watcher.start();
}

/** Stops the container watcher. Safe to call even if `start()` was never called. */
export function stop(): void {
  singleton.watcher?.stop();
}

export { ContainerWatcher, type ContainerWatcherDeps } from './watcher';
export { parseDockerSnapshot, resolveComposeService } from './docker-snapshot';
export { loadContainerWatcherConfig, type ContainerWatcherConfig } from './config';
export * from './detectors';
export {
  DEFAULT_BACKEND_COMPOSE_SERVICES,
  DEFAULT_KNOWN_COMPOSE_SERVICES,
  DEFAULT_ROOT_ALLOWED_COMPOSE_SERVICES,
} from './known-services';
export type {
  ContainerFinding,
  ContainerFindingKind,
  ContainerState,
  ContainerSummary,
} from './types';
