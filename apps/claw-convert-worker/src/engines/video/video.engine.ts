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

import {
  ALLOWED_OPS,
  CONTAINER_OUTPUTS,
  IMAGE_DEMUXERS,
  SUBTITLE_FORMATS,
  VIDEO_INPUTS,
} from './constants/video.constants';
import type { VideoSettingValues } from './types/video.types';
import { supportedOutput, videoDefaults } from './utilities/video-options.utility';
import { runVideoJob } from './utilities/video-run.utility';
import { VideoRefusal } from './utilities/video-refusal.utility';

function supports(input: FileFormat, op: FileOp | null, output: FileFormat): boolean {
  if (op !== null && !ALLOWED_OPS.has(op.type)) {
    return false;
  }
  if (VIDEO_INPUTS.has(input)) {
    return supportedOutput(output);
  }
  // Pictures and subtitle files only ever end up inside a video.
  return (
    (IMAGE_DEMUXERS.has(input) || SUBTITLE_FORMATS.has(input)) && CONTAINER_OUTPUTS.has(output)
  );
}

async function run(job: FileJob, settings: VideoSettingValues): Promise<FileJobResult> {
  const total = job.inputs.reduce((sum: number, input: FileJobInput) => sum + input.bytes, 0);
  if (total > job.limits.maxInputBytes) {
    return {
      ok: false,
      errorCode: FileErrorCode.LIMIT_EXCEEDED,
      errorParams: { limit: 'inputBytes', got: total, max: job.limits.maxInputBytes },
    };
  }
  try {
    return await runVideoJob(job, settings);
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

/** The video engine. `overrides` are admin values of its own settings; the rest keep defaults. */
export function createVideoEngine(overrides: Partial<VideoSettingValues> = {}): FileEngine {
  const settings = { ...videoDefaults(), ...overrides };
  return { id: FileEngineId.VIDEO, supports, run: (job) => run(job, settings) };
}
