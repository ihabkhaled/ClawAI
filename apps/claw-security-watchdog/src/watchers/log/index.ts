import { logger } from '../../shared/logger';
import { loadLogWatcherConfig } from './config';
import { LogWatcherEngine } from './log-watcher.engine';
import { tailFile, type TailHandle } from './tail-file';
import type { LogLineSource } from './types';

interface RunningState {
  engine: LogWatcherEngine | null;
  handles: TailHandle[];
}

/** Module-scoped state is held as one mutable object so no binding here needs `let`. */
const state: RunningState = { engine: null, handles: [] };

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Starts tailing every configured log file (app, nginx access/error, OS
 * auth) and feeding new lines through the detection engine. Safe to call
 * when some configured paths do not exist yet (a missing file is logged
 * once via the shared logger and otherwise skipped, rather than failing
 * `start()` for every other source).
 */
export async function start(): Promise<void> {
  if (state.engine) return; // already running

  const config = loadLogWatcherConfig();
  const engine = new LogWatcherEngine(config);
  state.engine = engine;

  const sources: [LogLineSource, string[]][] = [
    ['app', config.appLogPaths],
    ['nginx-access', config.nginxAccessLogPaths],
    ['nginx-error', config.nginxErrorLogPaths],
    ['os-auth', config.osAuthLogPaths],
  ];

  const newHandles: TailHandle[] = [];
  for (const [source, paths] of sources) {
    for (const filePath of paths) {
      const handle = await tailFile({
        filePath,
        onLine: (line, seq) => engine.processLine({ source, filePath, line, seq }),
        onTruncate: (previousSize, newSize) =>
          engine.notifyTruncation(filePath, previousSize, newSize),
        onError: (error) => {
          logger.error(
            { filePath, error: describeError(error) },
            '[watchdog:log] failed to tail file',
          );
        },
      });
      newHandles.push(handle);
    }
  }
  state.handles = newHandles;
}

/** Stops every tail and releases the engine. Idempotent. */
export async function stop(): Promise<void> {
  for (const handle of state.handles) {
    handle.stop();
  }
  state.handles = [];
  state.engine = null;
}
