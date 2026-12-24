import { assembleSettings, settingValues } from '@claw/shared-convert';
import {
  type FileEngine,
  FileEngineId,
  FileErrorCode,
  FileFormat,
  type FileJob,
  type FileJobInput,
  type FileJobResult,
  type FileOp,
} from '@claw/shared-types';

import { VIDEO_INPUTS } from '../video/constants/video.constants';
import { VideoRefusal } from '../video/utilities/video-refusal.utility';
import { ASSEMBLE_OUTPUT, SOUND_INPUTS } from './assemble.constants';
import type { AssembleSettingValues } from './assemble.types';
import { runAssembleJob } from './assemble-run.utility';

/** The spec, the clips, a voice and music; the one output is an MP4. */
function supports(input: FileFormat, op: FileOp | null, output: FileFormat): boolean {
  return (
    op === null &&
    output === ASSEMBLE_OUTPUT &&
    (input === FileFormat.JSON || VIDEO_INPUTS.has(input) || SOUND_INPUTS.has(input))
  );
}

async function run(job: FileJob, settings: AssembleSettingValues): Promise<FileJobResult> {
  if (!settings.enabled) {
    return { ok: false, errorCode: FileErrorCode.ENGINE_UNAVAILABLE };
  }
  const total = job.inputs.reduce((sum: number, input: FileJobInput) => sum + input.bytes, 0);
  if (total > job.limits.maxInputBytes) {
    return {
      ok: false,
      errorCode: FileErrorCode.LIMIT_EXCEEDED,
      errorParams: { limit: 'inputBytes', got: total, max: job.limits.maxInputBytes },
    };
  }
  try {
    return await runAssembleJob(job, settings);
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

/** `values` are what an admin set; anything left out keeps its seeded default. */
export function createAssembleEngine(values: Partial<AssembleSettingValues> = {}): FileEngine {
  const settings = { ...settingValues(assembleSettings), ...values };
  return { id: FileEngineId.ASSEMBLE, supports, run: (job) => run(job, settings) };
}
