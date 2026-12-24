import { Logger } from '@nestjs/common';
import { MediaProcessStatus } from '../../../common/enums';
import {
  createMediaTempDir,
  removeMediaTempDir,
  writeMediaTempFile,
} from '../../../common/utilities/media-process.utility';
import { detectAudioVolume } from '../adapters/media-tool.adapter';
import { AUDIO_PROBE_TEMP_NAME } from '../constants/transcription.constants';
import { AUDIO_PROBE_FORMAT_WHITELIST } from '../constants/video-processing.constants';
import { parseMaxVolumeDb } from './volume-detect.utility';

const logger = new Logger('AudioLevelUtility');

/** The PEAK level of a recording in dBFS. Never throws: null means "not measured", never "silent". */
export async function probePeakVolumeDb(base64: string): Promise<number | null> {
  let dir: string | null = null;
  try {
    dir = await createMediaTempDir();
    const inputPath = await writeMediaTempFile(
      dir,
      AUDIO_PROBE_TEMP_NAME,
      Buffer.from(base64, 'base64'),
    );
    const result = await detectAudioVolume(inputPath, undefined, AUDIO_PROBE_FORMAT_WHITELIST);
    return result.status === MediaProcessStatus.EXITED && result.exitCode === 0
      ? parseMaxVolumeDb(result.stderr)
      : null;
  } catch (error: unknown) {
    logger.warn(
      `probePeakVolumeDb: failed — ${error instanceof Error ? error.message : 'unknown error'}`,
    );
    return null;
  } finally {
    if (dir !== null) {
      await removeMediaTempDir(dir);
    }
  }
}
