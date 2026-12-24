import { FileErrorCode, type FileJob } from '@claw/shared-types';

import { ExternalTool } from '../../core/enums/external-tool.enum';
import { ToolStatus } from '../../core/enums/tool-status.enum';
import { runTool } from '../../core/process/run-tool.utility';
import { FFMPEG_MAX_ALLOC } from '../video/constants/video.constants';
import { refuseFailedTool, refuseUnlistedCodec } from '../video/utilities/video-refusal.utility';

/**
 * Runs ffmpeg with the drawn pictures on its standard input, so a frame never touches the disk. Same
 * caps and refusals as the other engines; Stop (the job's signal) and the time left kill the process tree.
 */
export async function ffmpegWithFrames(
  job: FileJob,
  args: readonly string[],
  frames: Buffer,
): Promise<void> {
  const result = await runTool(
    ExternalTool.FFMPEG,
    ['-hide_banner', '-v', 'error', '-y', '-max_alloc', FFMPEG_MAX_ALLOC, ...args],
    {
      cwd: job.scratchDir,
      timeoutMs: job.limits.timeoutMs,
      maxMemoryBytes: job.limits.maxMemoryBytes,
      maxFileBytes: job.limits.maxOutputBytes,
      signal: job.signal,
      stdin: frames,
    },
  );
  if (result.status === ToolStatus.OK) {
    return;
  }
  refuseUnlistedCodec(result.stderr);
  refuseFailedTool(result, FileErrorCode.CONVERSION_FAILED);
}
