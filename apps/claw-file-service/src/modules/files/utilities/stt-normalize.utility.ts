import { Logger } from '@nestjs/common';
import { MediaProcessStatus } from '../../../common/enums/media-process-status.enum';
import {
  createMediaTempDir,
  mediaTempPath,
  readMediaTempFile,
  removeMediaTempDir,
  writeMediaTempFile,
} from '../../../common/utilities/media-process.utility';
import { wholeFileMemoryBudget } from '../../../common/utilities/whole-file-memory-budget.utility';
import { normalizeSpeechAudio } from '../adapters/media-tool.adapter';
import {
  STT_NORMALIZE_MIME_TYPE,
  STT_NORMALIZE_OUTPUT_NAME,
} from '../constants/stt-accuracy.constants';
import { MEDIA_TEMP_INPUT_NAME } from '../constants/video-processing.constants';

import { type NormalizedSpeech } from '../types/stt-accuracy.types';

const logger = new Logger('SttNormalize');

/**
 * A voice note as 16 kHz mono, loudness-normalised MP3, or `null` when it cannot be made (ffmpeg
 * missing, the container unreadable, the output empty or over `maxBytes`): the caller then sends the
 * original. The input is the stored bytes, which were scanned when they were uploaded (rule 73): the
 * converted copy is derived from them, never from anything new. It runs inside the whole-file memory
 * budget, in a private temp dir with a fixed input name, argument array, no shell, and is removed in
 * `finally`. Never throws, never logs the bytes or the file name.
 */
export async function normalizeSpeechBytes(
  base64: string,
  maxBytes: number,
): Promise<NormalizedSpeech | null> {
  try {
    const source = Buffer.from(base64, 'base64');
    return await wholeFileMemoryBudget.run(source.length, async () => {
      const dir = await createMediaTempDir();
      try {
        const inputPath = await writeMediaTempFile(dir, MEDIA_TEMP_INPUT_NAME, source);
        const outputPath = mediaTempPath(dir, STT_NORMALIZE_OUTPUT_NAME);
        const result = await normalizeSpeechAudio(inputPath, outputPath);
        if (result.status !== MediaProcessStatus.EXITED || result.exitCode !== 0) {
          logger.warn(
            `normalizeSpeechBytes: ffmpeg status=${result.status} exit=${String(result.exitCode)} — sending the original`,
          );
          return null;
        }
        const output = await readMediaTempFile(outputPath, maxBytes);
        return output === null
          ? null
          : { base64: output.toString('base64'), mimeType: STT_NORMALIZE_MIME_TYPE };
      } finally {
        await removeMediaTempDir(dir);
      }
    });
  } catch (error: unknown) {
    logger.warn(
      `normalizeSpeechBytes: failed (${error instanceof Error ? error.name : 'unknown'}) — sending the original`,
    );
    return null;
  }
}
