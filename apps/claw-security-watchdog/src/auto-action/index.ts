export {
  AutoActionType,
  AUTO_ACTION_CATALOG,
  isKnownAutoActionType,
  getAutoActionCatalogEntry,
  isPlausibleTarget,
} from './action-catalog';
export type { AutoActionCatalogEntry, AutoActionTargetKind } from './action-catalog';
export type { AutoActionBackend } from './action-backend';
export { UnimplementedAutoActionBackend, InMemoryAutoActionBackend } from './action-backend';
export {
  checkAutoActionGuard,
  MIN_CONFIDENCE,
  CORRELATION_MIN_DOMAINS,
  DEFAULT_CORRELATION_WINDOW_MS,
} from './confidence-guard';
export type { AutoActionGuardInput, AutoActionGuardResult } from './confidence-guard';
export type { Scheduler, SchedulerHandle } from './undo-scheduler';
export { TimeoutScheduler } from './undo-scheduler';
export type {
  AutoActionAuditRecord,
  AutoActionAuditStatus,
  AutoActionsRepository,
  WatchdogEventsRepository,
} from './watchdog-actions-repository';
export {
  InMemoryAutoActionsRepository,
  InMemoryWatchdogEventsRepository,
} from './watchdog-actions-repository';
export { AutoActionExecutor } from './auto-action-executor';
export type { AutoActionExecutorDeps } from './auto-action-executor';
export type { WatchdogFindingDocument, WatchdogEventRecord } from './types';
