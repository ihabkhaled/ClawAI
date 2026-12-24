import { settingValues, type SettingValuesOf, slideshowSettings } from '@claw/shared-convert';
import {
  type FileEngine,
  FileEngineId,
  FileErrorCode,
  type FileFormat,
  type FileJob,
  type FileJobInput,
  type FileJobResult,
  type FileOp,
} from '@claw/shared-types';

import { CONTAINER_OUTPUTS } from '../video/constants/video.constants';
import type { VideoSettingValues } from '../video/types/video.types';
import { videoDefaults } from '../video/utilities/video-options.utility';
import { VideoRefusal } from '../video/utilities/video-refusal.utility';
import { PICTURE_TYPES, SLIDESHOW_OPS, SOUND_FORMATS } from './slideshow.constants';
import type { SlideshowSettingValues } from './slideshow.types';
import { runSlideshowJob } from './slideshow-run.utility';

/** The slideshow's switch and picture time belong to the video settings; the rest are its own. */
export function slideshowValues(
  video: VideoSettingValues,
  own: SettingValuesOf<typeof slideshowSettings>,
): SlideshowSettingValues {
  return {
    ...own,
    slideshowEnabled: video.slideshowEnabled,
    secondsPerImage: video.slideshowSecondsPerImage,
  };
}

export function slideshowDefaults(): SlideshowSettingValues {
  return slideshowValues(videoDefaults(), settingValues(slideshowSettings));
}

function supports(input: FileFormat, op: FileOp | null, output: FileFormat): boolean {
  return op !== null && !SLIDESHOW_OPS.has(op.type)
    ? false
    : (PICTURE_TYPES.has(input) || SOUND_FORMATS.has(input)) && CONTAINER_OUTPUTS.has(output);
}

async function run(job: FileJob, settings: SlideshowSettingValues): Promise<FileJobResult> {
  const total = job.inputs.reduce((sum: number, input: FileJobInput) => sum + input.bytes, 0);
  if (total > job.limits.maxInputBytes) {
    return {
      ok: false,
      errorCode: FileErrorCode.LIMIT_EXCEEDED,
      errorParams: { limit: 'inputBytes', got: total, max: job.limits.maxInputBytes },
    };
  }
  try {
    return await runSlideshowJob(job, settings);
  } catch (error: unknown) {
    if (error instanceof VideoRefusal) {
      return {
        ok: false,
        errorCode: error.errorCode,
        ...(error.errorParams && { errorParams: error.errorParams }),
      };
    }
    return { ok: false, errorCode: FileErrorCode.CONVERSION_FAILED };
  }
}

/** Pictures and an optional sound file as one short video. */
export function createSlideshowEngine(overrides: Partial<SlideshowSettingValues> = {}): FileEngine {
  const settings = { ...slideshowDefaults(), ...overrides };
  return { id: FileEngineId.VIDEO, supports, run: (job) => run(job, settings) };
}

/** Pictures (with at most sound beside them) going into a video container. */
export function isSlideshowJob(job: FileJob): boolean {
  return (
    CONTAINER_OUTPUTS.has(job.outputFormat) &&
    job.inputs.some((input) => PICTURE_TYPES.has(input.format)) &&
    job.inputs.every((input) => PICTURE_TYPES.has(input.format) || SOUND_FORMATS.has(input.format))
  );
}

/**
 * The registry holds one engine per id, so slideshows share the video engine's id (and with it the
 * one-media-job queue and the video limits): picture jobs go here, everything else to `video`.
 */
export function withSlideshow(
  video: FileEngine,
  slideshow: FileEngine = createSlideshowEngine(),
): FileEngine {
  return {
    id: video.id,
    supports: (input, op, output) =>
      [video, slideshow].some((engine) => engine.supports(input, op, output)),
    run: (job) => (isSlideshowJob(job) ? slideshow.run(job) : video.run(job)),
  };
}
