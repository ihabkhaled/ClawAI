import { settingValues, videoEngineSettings } from '@claw/shared-convert';
import { FileFormat } from '@claw/shared-types';

import {
  AUDIO_CODEC_ARGS,
  CONTAINER_OUTPUTS,
  FRAME_OUTPUTS,
  SUBTITLE_FORMATS,
} from '../constants/video.constants';
import type { VideoSettingValues } from '../types/video.types';

/** The defaults, keyed like the settings map; a host overlays what an admin changed. */
export function videoDefaults(): VideoSettingValues {
  return settingValues(videoEngineSettings);
}

/** What a video input can become. */
export function supportedOutput(output: FileFormat): boolean {
  return (
    CONTAINER_OUTPUTS.has(output) ||
    FRAME_OUTPUTS.has(output) ||
    SUBTITLE_FORMATS.has(output) ||
    AUDIO_CODEC_ARGS.has(output) ||
    output === FileFormat.GIF
  );
}
