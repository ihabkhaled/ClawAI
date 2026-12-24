import {
  FileErrorCode,
  type FileFormat,
  type FileJob,
  type FileJobOutput,
} from '@claw/shared-types';

import {
  AUDIO_CODEC_ARGS,
  DURATION_TOLERANCE_SEC,
  FRAME_OUTPUTS,
  SUBTITLE_FORMATS,
} from '../constants/video.constants';
import type { OutputExpectation } from '../types/video.types';
import { parseCues } from './subtitle.utility';
import { readUtf8, sizeOf } from './video-files.utility';
import { inputArgs, inspectMedia } from './video-probe.utility';
import { ffmpegOrRefuse, overLimit, refuse } from './video-refusal.utility';

function failed(check: string): never {
  return refuse(FileErrorCode.VERIFY_FAILED, { check });
}

/** Decodes every frame; a damaged output fails here instead of reaching the user. */
async function decodes(job: FileJob, filePath: string, format: FileFormat): Promise<void> {
  await ffmpegOrRefuse(job, ['-xerror', ...inputArgs(filePath, format), '-f', 'null', '-']);
}

function checkDuration(job: FileJob, got: number, expected: number): void {
  // Length the source header did not declare would end here, never as a silent cut.
  if (got > job.limits.maxDurationSec + DURATION_TOLERANCE_SEC) {
    overLimit('durationSec', got, job.limits.maxDurationSec);
  }
  if (Math.abs(got - expected) > DURATION_TOLERANCE_SEC) {
    failed('duration');
  }
}

async function checkSubtitles(job: FileJob, filePath: string): Promise<void> {
  if (parseCues(await readUtf8(filePath), job.limits.maxEntries).length === 0) {
    failed('cues');
  }
}

/** Asked after every new file: a job must not fill the shared disk before it is refused. */
export function assertDeliverable(job: FileJob, outputs: readonly FileJobOutput[]): void {
  const { maxOutputFiles, maxOutputBytes } = job.limits;
  if (outputs.length > maxOutputFiles) {
    overLimit('outputFiles', outputs.length, maxOutputFiles);
  }
  const bytes = outputs.reduce((sum, output) => sum + output.bytes, 0);
  if (bytes > maxOutputBytes) {
    overLimit('outputBytes', bytes, maxOutputBytes);
  }
}

/** Reopens an output and returns it, or refuses. */
export async function verifiedOutput(
  job: FileJob,
  filePath: string,
  expected: OutputExpectation,
  suggestedName?: string,
): Promise<FileJobOutput> {
  const { format, durationSec } = expected;
  const bytes = await sizeOf(filePath);
  if (bytes === 0) {
    failed('empty');
  }
  // prlimit stops a tool at the cap, so a file that reached it is not whole.
  if (bytes >= job.limits.maxOutputBytes) {
    overLimit('outputBytes', bytes, job.limits.maxOutputBytes);
  }
  const output = { path: filePath, format, bytes, ...(suggestedName && { suggestedName }) };
  if (SUBTITLE_FORMATS.has(format)) {
    await checkSubtitles(job, filePath);
    return output;
  }
  const media = await inspectMedia(job, { path: filePath, format, bytes }, 0);
  if (media === null) {
    return failed('reopen');
  }
  const hasStream = AUDIO_CODEC_ARGS.has(format) ? media.audioCodec !== null : media.width > 0;
  if (!hasStream) {
    failed('stream');
  }
  if (durationSec !== null && !FRAME_OUTPUTS.has(format)) {
    checkDuration(job, media.durationSec, durationSec);
  }
  await decodes(job, filePath, format);
  return output;
}
