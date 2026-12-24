import {
  type FileEngine,
  FileEngineId,
  FileErrorCode,
  FileFormat,
  type FileJob,
  type FileJobResult,
  type FileOp,
} from '@claw/shared-types';

import { VideoRefusal } from '../video/utilities/video-refusal.utility';
import type { MotionDeps, MotionSettingValues } from './motion.types';
import { CLIP_FORMATS, PICTURE_FORMATS, SOUND_FORMATS } from './motion.constants';
import { MOTION_DEPS } from './motion-deps.constants';
import { runMotionJob } from './motion-run.utility';

const ASSET_FORMATS: ReadonlySet<FileFormat> = new Set([
  FileFormat.JSON,
  ...PICTURE_FORMATS,
  ...CLIP_FORMATS,
  ...SOUND_FORMATS,
]);

/** The storyboard (JSON) and the pictures, clips and sound it names; the one output is an MP4. */
function supports(input: FileFormat, op: FileOp | null, output: FileFormat): boolean {
  return op === null && output === FileFormat.MP4 && ASSET_FORMATS.has(input);
}

async function run(
  job: FileJob,
  settings: MotionSettingValues,
  deps: MotionDeps,
): Promise<FileJobResult> {
  const total = job.inputs.reduce((sum, input) => sum + input.bytes, 0);
  if (total > job.limits.maxInputBytes) {
    return {
      ok: false,
      errorCode: FileErrorCode.LIMIT_EXCEEDED,
      errorParams: { limit: 'inputBytes', got: total, max: job.limits.maxInputBytes },
    };
  }
  try {
    return await runMotionJob(job, settings, deps);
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

/** A storyboard (JSON) plus its pictures, clips and sound as one drawn video. Heavy: one at a time, apart from the short lines. */
export function createMotionEngine(
  settings: MotionSettingValues,
  deps: MotionDeps = MOTION_DEPS,
): FileEngine {
  return { id: FileEngineId.MOTION, supports, run: (job) => run(job, settings, deps) };
}
