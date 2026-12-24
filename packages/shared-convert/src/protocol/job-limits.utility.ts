import { FileEngineId, type FileJobLimits } from '@claw/shared-types';

import { convertWorkerSettings } from '../settings/convert-worker.settings';
import { settingValues } from '../settings/setting-values.utility';
import type { JobQueueLimits, JobSettingValues } from './job-limits.types';

/** The defaults, keyed like the settings map; a host overlays what an admin changed. */
export function defaultJobSettings(): JobSettingValues {
  return settingValues(convertWorkerSettings);
}

/** Audio and video share one, much smaller, line. */
export function isMediaEngine(engine: FileEngineId): boolean {
  return engine === FileEngineId.AUDIO || engine === FileEngineId.VIDEO;
}

/** The drawn-video and the clip-joining engine: minutes of work, so they have a line of their own. */
export function isHeavyEngine(engine: FileEngineId): boolean {
  return engine === FileEngineId.MOTION || engine === FileEngineId.ASSEMBLE;
}

/** The limits of one job for the given engine: media engines get their own tighter ones. */
export function jobLimitsFor(engine: FileEngineId, values: JobSettingValues): FileJobLimits {
  const heavy: Partial<FileJobLimits> = {
    timeoutMs: values.heavyTimeoutMs,
    maxInputBytes: values.heavyMaxInputBytes,
    maxOutputBytes: values.heavyMaxOutputBytes,
    maxMemoryBytes: values.heavyMaxMemoryBytes,
    maxDurationSec: values.heavyMaxDurationSec,
    maxVideoHeight: values.heavyMaxHeight,
  };
  const media = new Map<FileEngineId, Partial<FileJobLimits>>([
    [FileEngineId.MOTION, heavy],
    [FileEngineId.ASSEMBLE, heavy],
    [
      FileEngineId.VIDEO,
      { maxInputBytes: values.videoMaxInputBytes, maxDurationSec: values.videoMaxDurationSec },
    ],
    [FileEngineId.AUDIO, { maxInputBytes: values.audioMaxInputBytes }],
  ]);
  return {
    timeoutMs: values.timeoutMs,
    maxInputBytes: values.maxInputBytes,
    maxOutputBytes: values.maxOutputBytes,
    maxOutputFiles: values.maxOutputFiles,
    maxMemoryBytes: values.maxMemoryBytes,
    maxPages: values.maxPages,
    maxPixels: values.maxPixels,
    maxEntries: values.maxEntries,
    maxDurationSec: values.audioMaxDurationSec,
    maxVideoHeight: values.videoMaxHeight,
    ...media.get(engine),
  };
}

export function queueLimitsFor(engine: FileEngineId, values: JobSettingValues): JobQueueLimits {
  if (isHeavyEngine(engine)) {
    return {
      concurrency: values.heavyConcurrency,
      queueMaxDepth: values.queueMaxDepth,
      queueWaitMs: values.heavyQueueWaitMs,
    };
  }
  const isMedia = isMediaEngine(engine);
  return {
    concurrency: isMedia ? values.mediaConcurrency : values.concurrency,
    queueMaxDepth: values.queueMaxDepth,
    queueWaitMs: values.queueWaitMs,
  };
}

/** No caller can ask for more than the largest value an admin could ever set. */
export function clampJobLimits(requested: FileJobLimits): FileJobLimits {
  const { settings } = convertWorkerSettings;
  return {
    timeoutMs: Math.min(requested.timeoutMs, settings.timeoutMs.max),
    maxInputBytes: Math.min(requested.maxInputBytes, settings.maxInputBytes.max),
    maxOutputBytes: Math.min(requested.maxOutputBytes, settings.maxOutputBytes.max),
    maxOutputFiles: Math.min(requested.maxOutputFiles, settings.maxOutputFiles.max),
    maxMemoryBytes: Math.min(requested.maxMemoryBytes, settings.maxMemoryBytes.max),
    maxPages: Math.min(requested.maxPages, settings.maxPages.max),
    maxPixels: Math.min(requested.maxPixels, settings.maxPixels.max),
    maxEntries: Math.min(requested.maxEntries, settings.maxEntries.max),
    maxDurationSec: Math.min(requested.maxDurationSec, settings.audioMaxDurationSec.max),
    maxVideoHeight: Math.min(requested.maxVideoHeight, settings.videoMaxHeight.max),
  };
}
