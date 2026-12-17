import type { CachedSettingsReader } from '@claw/shared-settings';

import { readResearchSetting } from '../../tunable-settings/utilities/research-tunables.utility';
import { deepWorkerSettings } from '../../tunable-settings/settings/deep-worker.settings';
import type { DeepWorkerLimits } from '../types/deep-research.types';

const BYTES_PER_MB = 1024 * 1024;

/** The limits as the registry holds them; a missing reader or a failing read serves the seeded defaults. */
export function readDeepWorkerLimits(reader?: CachedSettingsReader): DeepWorkerLimits {
  const read = (definition: (typeof deepWorkerSettings)[keyof typeof deepWorkerSettings]): number =>
    readResearchSetting(reader, definition);
  const backoffBaseMs = read(deepWorkerSettings.backoffBaseMs);
  return {
    jobsAtOnce: read(deepWorkerSettings.jobsAtOnce),
    fetchesPerJob: read(deepWorkerSettings.fetchesPerJob),
    fetchesTotal: read(deepWorkerSettings.fetchesTotal),
    headlessPageSharePercent: read(deepWorkerSettings.headlessPageSharePercent),
    memoryPauseMb: read(deepWorkerSettings.memoryPauseMb),
    memoryWaitMs: read(deepWorkerSettings.memoryWaitMs),
    tickMs: read(deepWorkerSettings.tickMs),
    leaseMs: read(deepWorkerSettings.leaseMs),
    sweepIntervalMs: read(deepWorkerSettings.sweepIntervalMs),
    backoffBaseMs,
    // The longest wait is never shorter than the first one, whatever was stored.
    backoffMaxMs: Math.max(backoffBaseMs, read(deepWorkerSettings.backoffMaxMs)),
  };
}

/** What a hand-built caller (a test, a path with no reader) runs with. */
export const DEFAULT_DEEP_WORKER_LIMITS: Readonly<DeepWorkerLimits> = readDeepWorkerLimits();

/** True when this process holds more memory than the pause threshold: no new job, no next slice. */
export function isUnderMemoryPressure(
  limits: Pick<DeepWorkerLimits, 'memoryPauseMb'>,
  residentBytes: number = process.memoryUsage.rss(),
): boolean {
  return residentBytes >= limits.memoryPauseMb * BYTES_PER_MB;
}

/**
 * How many of `pages` may try the headless browser: all of them at 100 %, none at 0 %, otherwise the
 * share rounded up so a small slice still gets one.
 */
export function headlessPageAllowance(pages: number, sharePercent: number): number {
  if (sharePercent >= 100) {
    return pages;
  }
  return sharePercent <= 0 ? 0 : Math.ceil((pages * sharePercent) / 100);
}
