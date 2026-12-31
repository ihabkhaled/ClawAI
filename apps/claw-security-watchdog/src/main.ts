import { readdir } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { start as startAiAlerts } from './ai-alerts/index.js';
import { start as startAlerting } from './alerting/index.js';
import { start as startEvidence } from './evidence/index.js';
import { startWatchdogHttpServer } from './http/server.js';
import { start as startResponse } from './response/index.js';
import { start as startRetention } from './retention/index.js';
import { start as startSelfTest } from './self-test/index.js';
import { logger } from './shared/logger.js';

interface WatcherEntryPoint {
  start?: () => void | Promise<void>;
}

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

// A rejected promise inside one watcher must never stop the whole monitor: log it and keep running.
process.on('unhandledRejection', (reason: unknown): void => {
  logger.error({ error: describeError(reason) }, 'unhandled rejection');
});

async function importWatcherEntryPoint(entryFilePath: string): Promise<WatcherEntryPoint> {
  const moduleUrl = pathToFileURL(entryFilePath).href;
  return (await import(moduleUrl)) as WatcherEntryPoint;
}

async function startWatcher(watcherName: string, watcherDirectory: string): Promise<void> {
  const entryFilePath = path.join(watcherDirectory, 'index.js');
  try {
    const watcherModule = await importWatcherEntryPoint(entryFilePath);
    if (typeof watcherModule.start !== 'function') {
      logger.warn({ watcher: watcherName }, 'watcher has no start() export; skipping');
      return;
    }
    await watcherModule.start();
    logger.info({ watcher: watcherName }, 'watcher started');
  } catch (error) {
    // One broken watcher must never take the rest of the fleet down with it, and must never stop
    // the next watcher from loading.
    logger.error({ watcher: watcherName, error: describeError(error) }, 'watcher failed to start');
  }
}

async function listWatcherDirectoryNames(watchersRoot: string): Promise<string[]> {
  try {
    // `watchersRoot` is always this module's own fixed `watchers` subdirectory, derived from
    // `import.meta.dirname` at the single call site below — never a user/network-supplied path.
    // eslint-disable-next-line security/detect-non-literal-fs-filename
    const entries = await readdir(watchersRoot, { withFileTypes: true });
    return entries.filter((entry) => entry.isDirectory()).map((entry) => entry.name);
  } catch (error) {
    logger.warn(
      { error: describeError(error) },
      'no watchers directory found; starting with zero watchers',
    );
    return [];
  }
}

/**
 * Starts one of this service's "always running" cross-cutting jobs — not a per-domain watcher
 * under `src/watchers/`, so never picked up by the readdir-and-start loop below. Same no-crash
 * contract as `startWatcher`: a broken cross-cutting job is logged, never thrown, and never
 * stops the watcher loop or another cross-cutting job from starting.
 */
async function startCrossCuttingJob(
  name: string,
  start: () => void | Promise<void>,
): Promise<void> {
  try {
    await start();
    logger.info({ job: name }, 'cross-cutting job started');
  } catch (error) {
    logger.error({ job: name, error: describeError(error) }, 'cross-cutting job failed to start');
  }
}

/**
 * Starts every watcher under `src/watchers/<domain>/index.ts` that exports a `start()` function.
 * This file never names a watcher: a subsystem agent adds a directory under `src/watchers/` and
 * this loop picks it up on the next boot, with no edit here. See README.md, "Adding a new
 * watcher".
 *
 * Alongside that, this bootstrap also starts this service's cross-cutting, non-watcher jobs —
 * retention's scheduler, alerting's findings watcher/digest scheduler, and the one combined HTTP
 * server (self-protection's heartbeat, alerting's admin routes, admin-settings' admin routes;
 * see `src/http/server.ts`). None of these are `src/watchers/<domain>` directories, so they are
 * never auto-discovered; they are started explicitly here instead, each independently, so one
 * failing never stops another.
 */
async function bootstrap(): Promise<void> {
  const watchersRoot = path.join(import.meta.dirname, 'watchers');
  const watcherDirectoryNames = await listWatcherDirectoryNames(watchersRoot);

  const watcherStartPromise =
    watcherDirectoryNames.length === 0
      ? Promise.resolve(logger.warn('watchers directory is empty; starting with zero watchers'))
      : Promise.all(
          watcherDirectoryNames.map((watcherName) =>
            startWatcher(watcherName, path.join(watchersRoot, watcherName)),
          ),
        ).then(() => {
          logger.info(
            { watcherCount: watcherDirectoryNames.length },
            'claw-security-watchdog bootstrap complete',
          );
        });

  await Promise.all([
    watcherStartPromise,
    startCrossCuttingJob('retention', startRetention),
    startCrossCuttingJob('response', () => {
      startResponse();
    }),
    startCrossCuttingJob('ai-alerts', () => {
      startAiAlerts();
    }),
    startCrossCuttingJob('self-test', startSelfTest),
    startCrossCuttingJob('evidence', startEvidence),
    startCrossCuttingJob('alerting', () => startAlerting({ startHttpServer: false })),
    startCrossCuttingJob('http-server', async () => {
      await startWatchdogHttpServer();
    }),
  ]);
}

void bootstrap();
