import { logger } from '../shared/logger';
import { loadRetentionConfig } from './config';
import { LocalFilesystemOffsiteArchiver } from './offsite-archiver';
import { runRetentionJob, type RetentionJobDeps, type RetentionRunSummary } from './retention-job';
import type { OffsiteArchiver, RetentionRepository } from './types';

export interface RetentionScheduler {
  stop(): void;
}

export interface RetentionSchedulerOverrides {
  archiver?: OffsiteArchiver;
  onRun?: (summaries: RetentionRunSummary[]) => void;
  onError?: (error: unknown) => void;
}

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Starts the recurring retention job on `config.intervalMs` (default: once a
 * day — see `config.ts`). This service has no DI container (see
 * `src/main.ts`: a plain `readdir`-and-`import()` bootstrap, not NestJS), so
 * this is a plain `setInterval` loop rather than a framework-managed
 * scheduler. `stop()` is exposed for graceful shutdown and for tests.
 */
export function startRetentionScheduler(
  repositories: RetentionRepository[],
  overrides: RetentionSchedulerOverrides = {},
): RetentionScheduler {
  const config = loadRetentionConfig();
  const archiver =
    overrides.archiver ?? new LocalFilesystemOffsiteArchiver(config.offsiteArchivePath);
  const onError =
    overrides.onError ??
    ((error: unknown) => logger.error({ error: describeError(error) }, 'retention run failed'));

  // A failed archive write means nothing gets deleted, so it must be visible.
  const onBatchFailed = (collection: string, error: unknown): void => {
    logger.error({ collection, error: describeError(error) }, 'retention archive failed');
  };

  const deps: RetentionJobDeps = { repositories, archiver, config, onBatchFailed };

  const tick = (): void => {
    runRetentionJob(deps).then(overrides.onRun, onError);
  };

  const handle = setInterval(tick, config.intervalMs);
  // Run once at startup too, so a freshly deployed container does not wait a
  // full interval before its first pass.
  tick();

  return {
    stop: () => clearInterval(handle),
  };
}
