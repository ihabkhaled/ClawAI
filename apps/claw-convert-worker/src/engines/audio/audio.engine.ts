import { type FileEngine, FileEngineId, type FileFormat, type FileOp } from '@claw/shared-types';

import {
  AUDIO_INPUTS,
  AUDIO_OPS,
  AUDIO_OUTPUTS,
  SUBTITLE_INPUTS,
  SUBTITLE_OUTPUTS,
  VIDEO_INPUTS,
} from './audio.constants';
import { convertAudio } from './audio-convert.utility';
import { defaultAudioSettings } from './audio-switches.utility';
import type { AudioSettingValues } from './audio.types';
import { convertSubtitles } from './subtitle-job.utility';

function isSubtitleJob(input: FileFormat, output: FileFormat): boolean {
  return SUBTITLE_INPUTS.has(input) && SUBTITLE_OUTPUTS.has(output) && input !== output;
}

function supports(input: FileFormat, op: FileOp | null, output: FileFormat): boolean {
  if (isSubtitleJob(input, output)) {
    return op === null;
  }
  const readable = AUDIO_INPUTS.has(input) || VIDEO_INPUTS.has(input);
  return readable && AUDIO_OUTPUTS.has(output) && (op === null || AUDIO_OPS.has(op.type));
}

/** Short audio (convert, extract, trim, merge, volume, speed, smaller) and subtitle writing. */
export function createAudioEngine(values: AudioSettingValues = defaultAudioSettings()): FileEngine {
  return {
    id: FileEngineId.AUDIO,
    supports,
    run(job) {
      const textOnly = job.inputs.every((input) => isSubtitleJob(input.format, job.outputFormat));
      return job.inputs.length > 0 && textOnly
        ? convertSubtitles(job, values)
        : convertAudio(job, values);
    },
  };
}

export const audioEngine = createAudioEngine();
