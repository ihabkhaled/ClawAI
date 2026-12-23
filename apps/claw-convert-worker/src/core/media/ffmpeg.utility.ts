import type { FileJob } from '@claw/shared-types';

import { MEDIA_DECODERS, MEDIA_DEMUXERS, MEDIA_PROTOCOLS } from '../constants/media.constants';
import { ExternalTool } from '../enums/external-tool.enum';
import { ToolStatus } from '../enums/tool-status.enum';
import { runTool } from '../process/run-tool.utility';
import type { MediaProbe } from '../types/media.types';
import type { ToolResult } from '../types/process.types';
import { mediaProbeSchema } from './media-probe.schema';

/**
 * One guarded ffmpeg input: local files only (no network, no playlists that pull other URLs), a demuxer
 * allow-list and a decoder allow-list, repeated before every `-i`.
 */
export function ffmpegInput(filePath: string): string[] {
  return [
    '-protocol_whitelist',
    MEDIA_PROTOCOLS,
    '-format_whitelist',
    MEDIA_DEMUXERS,
    '-codec_whitelist',
    MEDIA_DECODERS,
    '-i',
    `file:${filePath}`,
  ];
}

function options(job: FileJob): Parameters<typeof runTool>[2] {
  return {
    cwd: job.scratchDir,
    timeoutMs: job.limits.timeoutMs,
    maxMemoryBytes: job.limits.maxMemoryBytes,
    maxFileBytes: job.limits.maxOutputBytes,
    signal: job.signal,
  };
}

export function runFfmpeg(job: FileJob, args: readonly string[]): Promise<ToolResult> {
  return runTool(
    ExternalTool.FFMPEG,
    ['-nostdin', '-hide_banner', '-v', 'error', ...args],
    options(job),
  );
}

/** What ffprobe sees, or null when it cannot read the file. */
export async function probeMedia(job: FileJob, filePath: string): Promise<MediaProbe | null> {
  const result = await runTool(
    ExternalTool.FFPROBE,
    [
      '-v',
      'error',
      '-print_format',
      'json',
      '-show_format',
      '-show_streams',
      ...ffmpegInput(filePath),
    ],
    options(job),
  );
  if (result.status !== ToolStatus.OK) {
    return null;
  }
  try {
    return mediaProbeSchema.parse(JSON.parse(result.stdout.toString('utf8')));
  } catch {
    return null;
  }
}
