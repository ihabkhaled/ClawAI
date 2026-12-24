import { FileErrorCode, type FileErrorParams, type FileJob } from '@claw/shared-types';

import { UNLISTED_CODEC } from '../../../core/constants/media.constants';
import { ToolStatus } from '../../../core/enums/tool-status.enum';
import { runFfmpeg } from '../../../core/media/ffmpeg.utility';
import type { ToolResult } from '../../../core/types/process.types';
import {
  DECODED_PIXELS_SLACK,
  FFMPEG_MAX_ALLOC,
  TOO_MANY_PIXELS,
} from '../constants/video.constants';

/** An expected failure, thrown inside the engine and turned into its result by `run`. */
export class VideoRefusal extends Error {
  public constructor(
    public readonly errorCode: FileErrorCode,
    public readonly errorParams?: FileErrorParams,
  ) {
    super(errorCode);
  }
}

export function refuse(errorCode: FileErrorCode, errorParams?: FileErrorParams): never {
  throw new VideoRefusal(errorCode, errorParams);
}

/** `got` is what was asked for, `max` the number the user is told. */
export function overLimit(limit: string, got: number, max: number): never {
  return refuse(FileErrorCode.LIMIT_EXCEEDED, {
    limit,
    got: Math.ceil(got),
    max: Math.floor(max),
  });
}

export function failedCheck(check: string): never {
  return refuse(FileErrorCode.CONVERSION_FAILED, { check });
}

/** A stream whose decoder is not on the allow-list: the source is not one we read, not a broken engine. */
export function refuseUnlistedCodec(stderr: string): void {
  if (UNLISTED_CODEC.test(stderr)) {
    refuse(FileErrorCode.UNSUPPORTED_SOURCE, { check: 'codec' });
  }
}

/** A tool that did not succeed, as the honest code for it. */
export function refuseFailedTool(result: ToolResult, otherwise: FileErrorCode): never {
  if (result.status === ToolStatus.TIMED_OUT) {
    refuse(FileErrorCode.TIMEOUT);
  }
  if (result.status === ToolStatus.SPAWN_FAILED) {
    refuse(FileErrorCode.ENGINE_UNAVAILABLE);
  }
  return refuse(otherwise);
}

/** Every input of the command with the picture size its decoder may reach. */
function withPixelCap(job: FileJob, args: readonly string[]): string[] {
  const cap = String(Math.floor(job.limits.maxPixels * DECODED_PIXELS_SLACK));
  return args.flatMap((arg) => (arg === '-i' ? ['-max_pixels', cap, arg] : [arg]));
}

/** Runs ffmpeg and turns every bad end into an honest code. */
export async function ffmpegOrRefuse(job: FileJob, args: readonly string[]): Promise<ToolResult> {
  // `-y`: a second compression attempt writes over the first one, inside the job's own directory.
  const result = await runFfmpeg(job, [
    '-y',
    '-max_alloc',
    FFMPEG_MAX_ALLOC,
    ...withPixelCap(job, args),
  ]);
  // ffmpeg skips such pictures and may still end well.
  const tooBig = TOO_MANY_PIXELS.exec(result.stderr);
  if (tooBig) {
    overLimit('pixels', Number(tooBig[1]) * Number(tooBig[2]), job.limits.maxPixels);
  }
  if (result.status === ToolStatus.OK) {
    return result;
  }
  refuseUnlistedCodec(result.stderr);
  return refuseFailedTool(result, FileErrorCode.CONVERSION_FAILED);
}
