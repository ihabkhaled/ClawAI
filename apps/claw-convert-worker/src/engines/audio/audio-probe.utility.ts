import { FileErrorCode, type FileJob } from '@claw/shared-types';

import { UNLISTED_CODEC } from '../../core/constants/media.constants';
import { ExternalTool } from '../../core/enums/external-tool.enum';
import { ToolStatus } from '../../core/enums/tool-status.enum';
import { ffmpegInput, runFfmpeg } from '../../core/media/ffmpeg.utility';
import { runTool } from '../../core/process/run-tool.utility';
import type { ToolResult } from '../../core/types/process.types';
import { MICROSECONDS, PERSONAL_TAGS, PROGRESS_KEY } from './audio.constants';
import type { AudioFailure, AudioProbe, Outcome } from './audio.types';
import { done, fail } from './audio-outcome.utility';
import { audioProbeSchema } from './audio-probe.schema';

/** A tool that did not succeed, as an honest code. `otherwise` covers a plain non-zero exit. */
export function toolFailure(result: ToolResult, otherwise: FileErrorCode): AudioFailure {
  if (result.status === ToolStatus.TIMED_OUT) {
    return fail(FileErrorCode.TIMEOUT);
  }
  if (result.status === ToolStatus.SPAWN_FAILED) {
    return fail(FileErrorCode.ENGINE_UNAVAILABLE);
  }
  if (UNLISTED_CODEC.test(result.stderr)) {
    return fail(FileErrorCode.UNSUPPORTED_SOURCE, { check: 'codec' });
  }
  return fail(result.status === ToolStatus.ABORTED ? FileErrorCode.CONVERSION_FAILED : otherwise);
}

function parseProbe(json: string): AudioProbe | null {
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    return null;
  }
  const parsed = audioProbeSchema.safeParse(raw);
  if (!parsed.success) {
    return null;
  }
  const { streams, format } = parsed.data;
  const audio = streams.find((stream) => stream.codec_type === 'audio');
  const tagNames = [...Object.keys(format.tags), ...Object.keys(audio?.tags ?? {})];
  return {
    formatName: format.format_name,
    codec: audio?.codec_name ?? null,
    codecTag: audio?.codec_tag_string ?? '',
    sampleRate: audio?.sample_rate ?? 0,
    channels: audio?.channels ?? 0,
    bits: Math.max(audio?.bits_per_sample ?? 0, audio?.bits_per_raw_sample ?? 0),
    declaredSec: format.duration ?? null,
    hasTags: tagNames.some((name) => PERSONAL_TAGS.has(name.toLowerCase())),
  };
}

export async function probeAudio(job: FileJob, filePath: string): Promise<Outcome<AudioProbe>> {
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
    {
      cwd: job.scratchDir,
      timeoutMs: job.limits.timeoutMs,
      maxMemoryBytes: job.limits.maxMemoryBytes,
      signal: job.signal,
    },
  );
  if (result.status !== ToolStatus.OK) {
    return toolFailure(result, FileErrorCode.SOURCE_CORRUPT);
  }
  const probe = parseProbe(result.stdout.toString('utf8'));
  return probe === null ? fail(FileErrorCode.SOURCE_CORRUPT) : done(probe);
}

/** The real length of the first audio track: decoded, at most `capSec`, because headers lie. */
export async function decodedSeconds(
  job: FileJob,
  filePath: string,
  capSec: number,
): Promise<Outcome<number>> {
  const result = await runFfmpeg(job, [
    '-threads',
    '1',
    ...ffmpegInput(filePath),
    '-map',
    '0:a:0',
    '-t',
    String(capSec),
    '-nostats',
    '-progress',
    'pipe:1',
    '-f',
    'null',
    '-',
  ]);
  if (result.status !== ToolStatus.OK) {
    return toolFailure(result, FileErrorCode.SOURCE_CORRUPT);
  }
  const times = result.stdout
    .toString('utf8')
    .split('\n')
    .filter((line) => line.startsWith(PROGRESS_KEY))
    .map((line) => Number(line.slice(PROGRESS_KEY.length)))
    .filter((value) => Number.isFinite(value));
  const seconds = (times.at(-1) ?? 0) / MICROSECONDS;
  return seconds > 0 ? done(seconds) : fail(FileErrorCode.SOURCE_CORRUPT);
}
