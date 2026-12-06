import { constants } from 'node:fs';
import { access } from 'node:fs/promises';

import { reportWatcherActive, reportWatcherIdle } from '../../self-protection/watcher-reporter';
import { loadLogWatcherConfig } from './config';
import { LogWatcherEngine } from './log-watcher.engine';
import { createTailErrorHandler, isPermissionError } from './tail-errors';
import { tailFile, type TailHandle } from './tail-file';
import type { LogLineSource } from './types';

interface RunningState {
  engine: LogWatcherEngine | null;
  handles: TailHandle[];
  heartbeat: ReturnType<typeof setInterval> | null;
}

/** How often the log watcher proves it is alive; tailing is event-driven and has no pass of its own. */
const LOG_HEARTBEAT_MS = 60_000;

/** Module-scoped state is held as one mutable object so no binding here needs `let`. */
const state: RunningState = { engine: null, handles: [], heartbeat: null };

type PathState = 'readable' | 'missing' | 'unreadable';

async function pathState(filePath: string): Promise<PathState> {
  try {
    // `filePath` comes from this watcher's own config (env-var/fixed log paths), never user input.
    await access(filePath, constants.R_OK);
    return 'readable';
  } catch (error) {
    return isPermissionError(error) ? 'unreadable' : 'missing';
  }
}

/** Source kinds (app, nginx-access, ...) with no readable file, split by why, and how many files are readable. */
async function checkLogInputs(sources: readonly (readonly [LogLineSource, string[]])[]): Promise<{
  missingKinds: LogLineSource[];
  unreadableKinds: LogLineSource[];
  readableFiles: number;
}> {
  const missingKinds: LogLineSource[] = [];
  const unreadableKinds: LogLineSource[] = [];
  const counts = { readableFiles: 0 };
  for (const [kind, paths] of sources) {
    const states = await Promise.all(paths.map(pathState));
    const readable = states.filter((entry) => entry === 'readable').length;
    counts.readableFiles += readable;
    if (readable > 0) continue;
    if (states.includes('unreadable')) unreadableKinds.push(kind);
    else missingKinds.push(kind);
  }
  return { missingKinds, unreadableKinds, readableFiles: counts.readableFiles };
}

/** One heartbeat: active when any log file can be read, otherwise idle naming the missing kinds. */
async function reportLogHealth(
  sources: readonly (readonly [LogLineSource, string[]])[],
): Promise<void> {
  const { missingKinds, unreadableKinds, readableFiles } = await checkLogInputs(sources);
  if (readableFiles === 0 && unreadableKinds.length > 0) {
    reportWatcherIdle(
      'log',
      `input-unreadable:${unreadableKinds.join(',')}`,
      'The log files exist but the watchdog has no permission to read them; check the file permissions and the group the container runs as.',
    );
    return;
  }
  if (readableFiles === 0) {
    reportWatcherIdle(
      'log',
      `input-missing:${missingKinds.join(',') || 'log-files'}`,
      'None of the configured log files exist yet, so nothing is read.',
    );
    return;
  }
  reportWatcherActive(
    'log',
    missingKinds.length > 0
      ? `Reading logs; no file found for: ${missingKinds.join(', ')}.`
      : 'Reading logs.',
  );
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

  const warnedPaths = new Set<string>();
  const newHandles: TailHandle[] = [];
  for (const [source, paths] of sources) {
    for (const filePath of paths) {
      const handle = await tailFile({
        filePath,
        onLine: (line, seq) => engine.processLine({ source, filePath, line, seq }),
        onTruncate: (previousSize, newSize) =>
          engine.notifyTruncation(filePath, previousSize, newSize),
        onError: createTailErrorHandler(filePath, warnedPaths),
      });
      newHandles.push(handle);
    }
  }
  state.handles = newHandles;

  await reportLogHealth(sources);
  state.heartbeat = setInterval(() => {
    void reportLogHealth(sources);
  }, LOG_HEARTBEAT_MS);
  state.heartbeat.unref?.();
}

/** Stops every tail and releases the engine. Idempotent. */
export async function stop(): Promise<void> {
  for (const handle of state.handles) {
    handle.stop();
  }
  state.handles = [];
  state.engine = null;
  if (state.heartbeat) clearInterval(state.heartbeat);
  state.heartbeat = null;
}
