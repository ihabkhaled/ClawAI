import { cpus, loadavg } from 'node:os';

import type { CachedSettingsReader } from '@claw/shared-settings';

import { readResearchSetting } from '../../tunable-settings/utilities/research-tunables.utility';
import { deepWorkerSettings } from '../../tunable-settings/settings/deep-worker.settings';
import { readDeepJobRunLimits } from './deep-job-run-limits.utility';
import type { DeepWorkerLimits } from '../types/deep-research.types';

const BYTES_PER_MB = 1024 * 1024;

/** The limits as the registry holds them; a missing reader or a failing read serves the seeded defaults. */
export function readDeepWorkerLimits(reader?: CachedSettingsReader): DeepWorkerLimits {
  const read = (definition: (typeof deepWorkerSettings)[keyof typeof deepWorkerSettings]): number =>
    readResearchSetting(reader, definition);
  const backoffBaseMs = read(deepWorkerSettings.backoffBaseMs);
  return {
    ...readDeepJobRunLimits(reader),
    jobsAtOnce: read(deepWorkerSettings.jobsAtOnce),
    fetchesPerJob: read(deepWorkerSettings.fetchesPerJob),
    fetchesTotal: read(deepWorkerSettings.fetchesTotal),
    headlessPageSharePercent: read(deepWorkerSettings.headlessPageSharePercent),
    loadPausePercent: read(deepWorkerSettings.loadPausePercent),
    loadWaitMs: read(deepWorkerSettings.loadWaitMs),
    bandwidthKbPerSecPerJob: read(deepWorkerSettings.bandwidthKbPerSecPerJob),
    perSiteConcurrency: read(deepWorkerSettings.perSiteConcurrency),
    perSiteDelayMs: read(deepWorkerSettings.perSiteDelayMs),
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

const BYTES_PER_KB = 1024;
const MS_PER_SECOND = 1000;
// invariant(math): a load average of 1.0 per core is 100 percent.
const LOAD_PERCENT_PER_CORE = 100;

/**
 * True when the host is busier than the pause threshold: no new job, no next slice, until it calms down. The
 * one-minute load average is read per call (cheap). The load average is the whole host's, so it is divided by the
 * host's cores: `availableParallelism()` would give a CPU-limited container (the 1-CPU worker) one core and pause it
 * whenever the host load passed 1.5, however many cores the host has; on a system that has none (Windows) it is 0 and never pauses.
 */
export function isUnderLoadPressure(
  limits: Pick<DeepWorkerLimits, 'loadPausePercent'>,
  load: number = loadavg()[0] ?? 0,
  cores: number = cpus().length,
): boolean {
  return (load / Math.max(1, cores)) * LOAD_PERCENT_PER_CORE >= limits.loadPausePercent;
}

/**
 * How long a job must wait so its average download speed stays under its cap: the time the bytes it just read
 * should have taken, minus the time they really took. 0 when it is within the cap or the cap is off.
 */
export function bandwidthPauseMs(bytes: number, elapsedMs: number, kbPerSec: number): number {
  if (kbPerSec <= 0 || bytes <= 0) {
    return 0;
  }
  const wantedMs = (bytes / (kbPerSec * BYTES_PER_KB)) * MS_PER_SECOND;
  return Math.max(0, Math.ceil(wantedMs - elapsedMs));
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
