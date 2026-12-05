import { DockerCliContainerInspector } from './inspector';
import { ContainerWatcher } from './watcher';

/** Holds the lazily-created singleton. A `const` wrapper so no `let` sits at module scope. */
const singleton: { watcher: ContainerWatcher | null } = { watcher: null };

/**
 * Starts the container/service watcher (idempotent — calling this again
 * while already running just (re)starts the same instance's timer). Polls
 * Docker every `WATCHDOG_CONTAINER_INTERVAL_MS` (default 20000ms).
 */
export function start(): void {
  singleton.watcher ??= new ContainerWatcher({ inspector: new DockerCliContainerInspector() });
  singleton.watcher.start();
}

/** Stops the container/service watcher. Safe to call even if `start()` was never called. */
export function stop(): void {
  singleton.watcher?.stop();
}

export { ContainerWatcher, type ContainerWatcherDeps } from './watcher';
export { DockerCliContainerInspector } from './inspector';
export { loadContainerWatcherConfig, type ContainerWatcherConfig } from './config';
export {
  DEFAULT_BACKEND_COMPOSE_SERVICES,
  DEFAULT_KNOWN_COMPOSE_SERVICES,
  DEFAULT_ROOT_ALLOWED_COMPOSE_SERVICES,
} from './known-services';
export type {
  ContainerFinding,
  ContainerFindingKind,
  ContainerInspector,
  ContainerState,
  ContainerSummary,
} from './types';
