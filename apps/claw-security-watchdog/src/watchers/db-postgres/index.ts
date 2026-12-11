import { readSavedRowLevelFlagging } from '../../admin-settings/services/row-level-flagging.service';
import { createRowLevelFlaggingReader, loadPostgresTargetsConfig } from './config';
import { NullPostgresMetadataDataSource } from './data-source';
import { PostgresLiveDataSource } from './live-data-source';
import { DbPostgresWatcher, type DbPostgresWatcherOptions } from './watcher';

export type { DbPostgresWatcherOptions } from './watcher';
export { DbPostgresWatcher } from './watcher';
export type {
  AuthFailureThresholds,
  ConnectionSpikeThresholds,
  PgAuthFailureEvent,
  PgConnectionSnapshot,
  PgQueryEvent,
  PostgresMetadataDataSource,
} from './types';
export { FakePostgresMetadataDataSource, NullPostgresMetadataDataSource } from './data-source';
export { PostgresLiveDataSource } from './live-data-source';

export type StartDbPostgresWatcherOptions = Partial<DbPostgresWatcherOptions>;

interface DbPostgresWatcherController {
  start: (options?: StartDbPostgresWatcherOptions) => DbPostgresWatcher;
  stop: () => void;
}

/**
 * State lives inside this closure (not at module scope) so there is exactly one mutable binding,
 * owned by the two functions that are allowed to touch it.
 */
function createDbPostgresWatcherController(): DbPostgresWatcherController {
  let activeWatcher: DbPostgresWatcher | null = null;

  function start(options: StartDbPostgresWatcherOptions = {}): DbPostgresWatcher {
    if (activeWatcher) {
      return activeWatcher;
    }
    const targetsConfig = loadPostgresTargetsConfig();
    const watcher = new DbPostgresWatcher({
      dataSource:
        options.dataSource ??
        (targetsConfig.targets.length > 0
          ? new PostgresLiveDataSource(targetsConfig.targets)
          : new NullPostgresMetadataDataSource()),
      postureThresholds: options.postureThresholds ?? { longQueryMs: targetsConfig.longQueryMs },
      intervalMs: options.intervalMs,
      connectionSpikeThresholds: options.connectionSpikeThresholds,
      authFailureThresholds: options.authFailureThresholds,
      isRowLevelFlaggingEnabled:
        options.isRowLevelFlaggingEnabled ??
        createRowLevelFlaggingReader(readSavedRowLevelFlagging),
      now: options.now,
      idGenerator: options.idGenerator,
    });
    watcher.start();
    activeWatcher = watcher;
    return watcher;
  }

  function stop(): void {
    activeWatcher?.stop();
    activeWatcher = null;
  }

  return { start, stop };
}

const controller = createDbPostgresWatcherController();

/**
 * Starts the Postgres metadata watcher (idempotent — calling `start()` again while already
 * running just returns the existing instance). Defaults to a no-op data source so this never
 * accidentally opens a real DB connection if the caller forgets to supply one; wire in a real
 * `PostgresMetadataDataSource` via `dataSource` in the service's composition layer.
 */
export function start(options: StartDbPostgresWatcherOptions = {}): DbPostgresWatcher {
  return controller.start(options);
}

/** Stops the watcher started by `start()`, if any. Safe to call multiple times. */
export function stop(): void {
  controller.stop();
}
