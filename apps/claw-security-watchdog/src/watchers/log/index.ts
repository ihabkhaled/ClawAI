import { randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import { access, stat } from 'node:fs/promises';
import path from 'node:path';

import { emitWatchdogEvent } from '../../shared/event-bus';
import {
  reportWatcherActive,
  reportWatcherIdle,
  type WatcherIdleReason,
} from '../../self-protection/watcher-reporter';
import { COLLECTOR_STALE_AFTER_MS, loadHostCollectorDir } from '../host/config';
import { loadLogWatcherConfig } from './config';
import { MongoAuthSourceBaselineStore } from './auth-source-baseline';
import { LogWatcherEngine } from './log-watcher.engine';
import { createTailErrorHandler, isPermissionError } from './tail-errors';
import { tailFile, type TailHandle } from './tail-file';
import type { LogLineSource } from './types';

interface RunningState {
  engine: LogWatcherEngine | null;
  handles: TailHandle[];
  heartbeat: ReturnType<typeof setInterval> | null;
  /** Source kinds that had a readable file on the last pass: losing one is a tamper signal. */
  readableKinds: Set<LogLineSource>;
}

/** How often the log watcher proves it is alive; tailing is event-driven and has no pass of its own. */
const LOG_HEARTBEAT_MS = 60_000;

/** Module-scoped state is held as one mutable object so no binding here needs `let`. */
const state: RunningState = {
  engine: null,
  handles: [],
  heartbeat: null,
  readableKinds: new Set(),
};

type PathState = 'readable' | 'missing' | 'unreadable' | 'not-a-file' | 'stale';

/**
 * A log the host collector copies for us (production: the sign-in log). The collector touches it on
 * every good pass, so an old one means nothing new will arrive, however quiet the host is.
 */
function isCollectorCopy(filePath: string): boolean {
  return path.resolve(path.dirname(filePath)) === path.resolve(loadHostCollectorDir());
}

async function pathState(filePath: string): Promise<PathState> {
  try {
    // `filePath` comes from this watcher's own config (env-var/fixed log paths), never user input.
    await access(filePath, constants.R_OK);
    // Docker makes an empty directory when the file it should mount does not exist on the host.
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- same configured log path.
    const info = await stat(filePath);
    if (!info.isFile()) return 'not-a-file';
    const age = Date.now() - info.mtimeMs;
    return isCollectorCopy(filePath) && age > COLLECTOR_STALE_AFTER_MS ? 'stale' : 'readable';
  } catch (error) {
    return isPermissionError(error) ? 'unreadable' : 'missing';
  }
}

interface LogInputs {
  missingKinds: LogLineSource[];
  unreadableKinds: LogLineSource[];
  /** Kinds with a configured path that is a directory (or anything else that is not a file). */
  notAFileKinds: LogLineSource[];
  /** Kinds whose collector copy is no longer being refreshed. */
  staleKinds: LogLineSource[];
  readableFiles: number;
}

/** Source kinds (app, nginx-access, ...) with no readable file, split by why, and how many files are readable. */
async function checkLogInputs(
  sources: readonly (readonly [LogLineSource, string[]])[],
): Promise<LogInputs> {
  const inputs: LogInputs = {
    missingKinds: [],
    unreadableKinds: [],
    notAFileKinds: [],
    staleKinds: [],
    readableFiles: 0,
  };
  for (const [kind, paths] of sources) {
    const states = await Promise.all(paths.map(pathState));
    const readable = states.filter((entry) => entry === 'readable').length;
    inputs.readableFiles += readable;
    if (states.includes('not-a-file')) inputs.notAFileKinds.push(kind);
    if (readable > 0) continue;
    if (states.includes('stale')) inputs.staleKinds.push(kind);
    else if (states.includes('unreadable')) inputs.unreadableKinds.push(kind);
    else inputs.missingKinds.push(kind);
  }
  return inputs;
}

/**
 * A log source that WAS readable and is not any more (deleted, rotated away, chmod-ed) is how an attacker
 * blinds this watcher, so it is reported as an event, not only as an idle state. A source that was never
 * readable (not mounted yet) stays a quiet idle.
 */
function reportLostInputs(lostKinds: readonly LogLineSource[]): void {
  if (lostKinds.length === 0) return;
  emitWatchdogEvent({
    id: randomUUID(),
    domain: 'log',
    severity: 'suspicious',
    source: 'log-watcher',
    detectedAt: new Date().toISOString(),
    summary: `A log source that was readable stopped being readable: ${lostKinds.join(', ')}`,
    rawEvidence: { kind: 'log-input-lost', lostKinds },
  });
}

/** Why the watcher is not healthy, as `[reason, message]`, or null when it is. */
function inputProblem(
  inputs: LogInputs,
  authConfigured: boolean,
): [WatcherIdleReason, string] | null {
  const { missingKinds, unreadableKinds, notAFileKinds, staleKinds, readableFiles } = inputs;
  if (notAFileKinds.length > 0) {
    return [
      `input-unreadable:${notAFileKinds.join(',')}`,
      'A configured log path is a directory, not a file. Docker creates one when the file to mount is missing on the host: create the file there and recreate the container.',
    ];
  }
  if (unreadableKinds.length > 0) {
    return [
      `input-unreadable:${unreadableKinds.join(',')}`,
      'The log files exist but the watchdog has no permission to read them; check the file permissions and the group the container runs as.',
    ];
  }
  if (staleKinds.length > 0) {
    return [
      'host-collector-stale',
      `The host collector stopped refreshing its copy of: ${staleKinds.join(', ')}. Check claw-watchdog-collector.service on the host.`,
    ];
  }
  if (readableFiles === 0) {
    return [
      `input-missing:${missingKinds.join(',') || 'log-files'}`,
      'None of the configured log files exist yet, so nothing is read.',
    ];
  }
  // Sign-ins to the server are watched nowhere else.
  if (authConfigured && missingKinds.includes('os-auth')) {
    return [
      'input-missing:os-auth',
      'The server sign-in log does not exist, so ssh and sudo are not watched. In production the host collector writes it: check claw-watchdog-collector.service.',
    ];
  }
  return null;
}

/** One heartbeat: active when the logs can be read, otherwise idle naming what is wrong. */
async function reportLogHealth(
  sources: readonly (readonly [LogLineSource, string[]])[],
): Promise<void> {
  const inputs = await checkLogInputs(sources);
  const { missingKinds, unreadableKinds, notAFileKinds, staleKinds } = inputs;
  const notReadable = new Set<LogLineSource>([
    ...missingKinds,
    ...unreadableKinds,
    ...notAFileKinds,
    ...staleKinds,
  ]);
  const readableNow = new Set(
    sources.map(([kind]) => kind).filter((kind) => !notReadable.has(kind)),
  );
  reportLostInputs([...state.readableKinds].filter((kind) => !readableNow.has(kind)));
  state.readableKinds = readableNow;
  const authConfigured = sources.some(([kind, paths]) => kind === 'os-auth' && paths.length > 0);
  const problem = inputProblem(inputs, authConfigured);
  if (problem) {
    reportWatcherIdle('log', ...problem);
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
 * once via the shared logger and read from its first line when it appears,
 * rather than failing `start()` for every other source).
 */
export async function start(): Promise<void> {
  if (state.engine) return; // already running

  const config = loadLogWatcherConfig();
  const engine = new LogWatcherEngine(
    config,
    emitWatchdogEvent,
    new MongoAuthSourceBaselineStore(),
  );
  await engine.initAuthBaseline();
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
  state.readableKinds = new Set();
}
