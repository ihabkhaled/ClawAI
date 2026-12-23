import type { convertWorkerSettings } from '../settings/convert-worker.settings';
import type { SettingValuesOf } from '../settings/setting-values.types';

export type JobSettingValues = SettingValuesOf<typeof convertWorkerSettings>;

/** How busy the worker may be. Sent by the caller from its settings with every job. */
export type JobQueueLimits = { concurrency: number; queueMaxDepth: number; queueWaitMs: number };
