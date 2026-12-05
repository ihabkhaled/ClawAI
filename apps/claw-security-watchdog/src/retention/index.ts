import { createDefaultRetentionRepositories } from './mongo-retention-repository';
import { startRetentionScheduler } from './retention-scheduler';

export type {
  ArchiveResult,
  OffsiteArchiver,
  RetainedRecord,
  RetentionConfig,
  RetentionRepository,
  WatchdogCollection,
} from './types';
export { DEFAULT_RETENTION_DAYS, loadRetentionConfig } from './config';
export { LocalFilesystemOffsiteArchiver } from './offsite-archiver';
export { runRetentionJob, type RetentionJobDeps, type RetentionRunSummary } from './retention-job';
export {
  startRetentionScheduler,
  type RetentionScheduler,
  type RetentionSchedulerOverrides,
} from './retention-scheduler';
export {
  createDefaultRetentionRepositories,
  createWatchdogActionsRetentionRepository,
  createWatchdogEventsRetentionRepository,
  createWatchdogFindingsRetentionRepository,
} from './mongo-retention-repository';

/**
 * Entry point for the retention module. Not a `src/watchers/<domain>`
 * directory (retention prunes all three collections at once, it is not a
 * per-domain watcher), so `main.ts`'s `readdir`-over-`watchers/` loader does
 * not pick this up automatically. Whoever extends `main.ts` to also start
 * this service's cross-cutting background jobs (self-protection, auto-action,
 * retention) should call this the same way a watcher's `start()` is called.
 */
export function start(): void {
  startRetentionScheduler(createDefaultRetentionRepositories());
}
