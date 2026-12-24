import { FileErrorCode, FileFormat, type FileJob, type FileJobInput } from '@claw/shared-types';

import {
  MEDIA_DECODERS,
  MEDIA_PROTOCOLS,
  SOUND_UNREADABLE_NOTE,
} from '../../../core/constants/media.constants';
import { ExternalTool } from '../../../core/enums/external-tool.enum';
import { ToolStatus } from '../../../core/enums/tool-status.enum';
import { ffmpegInput } from '../../../core/media/ffmpeg.utility';
import { readableCopy } from '../../../core/media/readable-copy.utility';
import { runTool } from '../../../core/process/run-tool.utility';
import {
  AUDIO_CODEC_ARGS,
  DURATION_TOLERANCE_SEC,
  FFMPEG_THREADS,
  HDR_TRANSFERS,
  IMAGE_DEMUXERS,
  MAX_STREAMS,
  OPAQUE,
  PROBE_FORMAT_NAMES,
} from '../constants/video.constants';
import type { MediaFacts, PacketFacts, VideoSource } from '../types/video.types';
import { probeSchema } from './video-probe.schema';
import { sizeOf } from './video-files.utility';
import {
  ffmpegOrRefuse,
  overLimit,
  refuse,
  refuseFailedTool,
  refuseUnlistedCodec,
  VideoRefusal,
} from './video-refusal.utility';

/** How a file of this format is opened: stills get their one demuxer, the rest the allow-list. */
export function inputArgs(filePath: string, format: FileFormat): string[] {
  const image = IMAGE_DEMUXERS.get(format);
  return image === undefined
    ? ffmpegInput(filePath)
    : [
        ...['-protocol_whitelist', MEDIA_PROTOCOLS, '-codec_whitelist', MEDIA_DECODERS],
        ...['-f', image, '-i', `file:${filePath}`],
      ];
}

async function ffprobe(job: FileJob, args: readonly string[]): Promise<string | null> {
  const result = await runTool(ExternalTool.FFPROBE, ['-v', 'error', ...args], {
    cwd: job.scratchDir,
    timeoutMs: job.limits.timeoutMs,
    maxMemoryBytes: job.limits.maxMemoryBytes,
    signal: job.signal,
  });
  if (result.status === ToolStatus.SPAWN_FAILED) {
    refuse(FileErrorCode.ENGINE_UNAVAILABLE);
  }
  refuseUnlistedCodec(result.stderr);
  return result.status === ToolStatus.OK ? result.stdout.toString('utf8') : null;
}

function parsedJson(text: string | null): unknown {
  try {
    return text === null ? null : JSON.parse(text);
  } catch {
    return null;
  }
}

/** `32:27` as a number; 1 when the file says nothing useful. */
function pixelRatio(value: string | undefined): number {
  const [across = Number.NaN, down = Number.NaN] = (value ?? '').split(':').map(Number);
  return across > 0 && down > 0 ? across / down : 1;
}

/**
 * Walks the packets that are really in the file: when each picture starts, and where the last packet
 * of any stream ends. Reads the file once, decodes nothing.
 */
export async function readPackets(
  job: FileJob,
  input: Pick<FileJobInput, 'path' | 'format'>,
  facts: MediaFacts,
): Promise<PacketFacts> {
  const listing = await ffprobe(job, [
    '-show_entries',
    'packet=stream_index,pts_time,duration_time',
    '-of',
    'csv=p=0',
    ...inputArgs(input.path, input.format),
  ]);
  const pictureTimes: number[] = [];
  let pictureEndSec = 0;
  let endSec = 0;
  for (const line of (listing ?? '').split('\n')) {
    const [stream, pts, length] = line.split(',').map(Number);
    if (pts === undefined || !Number.isFinite(pts)) {
      continue;
    }
    const at = pts - facts.startSec;
    const end = at + (length !== undefined && length > 0 ? length : 0);
    endSec = Math.max(endSec, end);
    if (stream === facts.pictureStream) {
      pictureTimes.push(at);
      pictureEndSec = Math.max(pictureEndSec, end);
    }
  }
  // Packets come in decoding order.
  pictureTimes.sort((left, right) => left - right);
  return { pictureTimes, pictureEndSec, endSec };
}

/** ffmpeg decodes what is left of a cut-off file and calls it a success, so its length is compared. */
export function assertWhole(facts: MediaFacts, packets: PacketFacts): void {
  if (facts.durationSec - packets.endSec > DURATION_TOLERANCE_SEC) {
    refuse(FileErrorCode.SOURCE_CORRUPT, {
      check: 'duration',
      got: Math.round(packets.endSec),
      max: Math.round(facts.durationSec),
    });
  }
}

/** An animated GIF whose clear parts would turn into whatever colour hides behind them. */
async function hasClearParts(job: FileJob, input: FileJobInput): Promise<boolean> {
  if (input.format !== FileFormat.GIF) {
    return false;
  }
  const lowest = 'lavfi.signalstats.YMIN';
  const { stdout } = await ffmpegOrRefuse(job, [
    '-threads',
    FFMPEG_THREADS,
    ...ffmpegInput(input.path),
    '-vf',
    `alphaextract,signalstats,metadata=print:key=${lowest}:file=-`,
    '-f',
    'null',
    '-',
  ]);
  return [...stdout.toString('utf8').matchAll(/YMIN=(\d+)/gu)].some(
    ([, value]) => Number(value) < OPAQUE,
  );
}

/** What ffprobe sees, or null when the file is not the media its format claims. */
export async function inspectMedia(
  job: FileJob,
  input: Pick<FileJobInput, 'path' | 'format' | 'bytes'>,
  inputIndex: number,
): Promise<MediaFacts | null> {
  const args = ['-print_format', 'json', '-show_format', '-show_streams'];
  const parsed = probeSchema.safeParse(
    parsedJson(await ffprobe(job, [...args, ...inputArgs(input.path, input.format)])),
  );
  if (!parsed.success) {
    return null;
  }
  const { streams, format } = parsed.data;
  if (!(format.format_name ?? '').includes(PROBE_FORMAT_NAMES.get(input.format) ?? '?')) {
    return null;
  }
  if (streams.length > MAX_STREAMS) {
    overLimit('streams', streams.length, MAX_STREAMS);
  }
  if (streams.some((stream) => /^(?:enc|drm)/u.test(stream.codec_tag_string ?? ''))) {
    refuse(FileErrorCode.PROTECTED_CONTENT);
  }
  const videos = streams.filter(
    (stream) => stream.codec_type === 'video' && stream.disposition?.attached_pic !== 1,
  );
  const audios = streams.filter((stream) => stream.codec_type === 'audio');
  const video = videos[0];
  const declared = Number(format.duration);
  const start = Number(format.start_time);
  // Phones store portrait video sideways with a rotation; ffmpeg turns it upright when decoding.
  const rotations = (video?.side_data_list ?? []).map((data) => Math.abs(data.rotation ?? 0));
  const isSideways = rotations.some((rotation) => rotation % 180 === 90);
  // Players show a file with wide pixels wider than it is stored.
  const shownWidth = Math.round((video?.width ?? 0) * pixelRatio(video?.sample_aspect_ratio));
  const size = [shownWidth, video?.height ?? 0];
  const [width = 0, height = 0] = isSideways ? [size[1], size[0]] : size;
  return {
    path: input.path,
    format: input.format,
    bytes: input.bytes,
    inputIndex,
    durationSec: Number.isFinite(declared) && declared > 0 ? declared : 0,
    width,
    height,
    videoCodec: video?.codec_name ?? '',
    audioCodec: audios[0]?.codec_name ?? null,
    subtitleCodecs: streams
      .filter((stream) => stream.codec_type === 'subtitle')
      .map((stream) => stream.codec_name ?? ''),
    extraStreams: videos.length > 1 || audios.length > 1,
    stretched: video !== undefined && shownWidth !== video.width,
    turned: rotations.some((rotation) => rotation !== 0),
    hdr: HDR_TRANSFERS.has(video?.color_transfer ?? ''),
    pictureStream: video?.index ?? null,
    startSec: Number.isFinite(start) ? start : 0,
  };
}

/** A video or picture input that passes every check made before decoding. */
async function openAsIs(
  job: FileJob,
  input: FileJobInput,
  inputIndex: number,
): Promise<VideoSource> {
  const facts = await inspectMedia(job, input, inputIndex);
  if (facts === null || facts.videoCodec === '' || facts.width <= 0 || facts.height <= 0) {
    refuse(FileErrorCode.SOURCE_CORRUPT);
  }
  const pixels = facts.width * facts.height;
  if (pixels > job.limits.maxPixels) {
    overLimit('pixels', pixels, job.limits.maxPixels);
  }
  if (IMAGE_DEMUXERS.has(input.format)) {
    return { ...facts, clear: false, pictureTimes: [0], pictureEndSec: 0 };
  }
  if (facts.durationSec > job.limits.maxDurationSec) {
    overLimit('durationSec', facts.durationSec, job.limits.maxDurationSec);
  }
  const packets = await readPackets(job, input, facts);
  assertWhole(facts, packets);
  // Browser recordings declare no length at all.
  const durationSec = facts.durationSec > 0 ? facts.durationSec : packets.endSec;
  if (durationSec <= 0 || packets.pictureTimes.length === 0) {
    refuse(FileErrorCode.SOURCE_CORRUPT);
  }
  if (durationSec > job.limits.maxDurationSec) {
    overLimit('durationSec', durationSec, job.limits.maxDurationSec);
  }
  const { pictureTimes, pictureEndSec } = packets;
  const clear = await hasClearParts(job, input);
  return { ...facts, durationSec, clear, pictureTimes, pictureEndSec };
}

/**
 * Opens a source. A track whose decoder is not on the allow-list (a DTS second sound track, an odd
 * subtitle) is left out, never opened, and `notes` says so; only a file whose picture cannot be read
 * is refused for its codec.
 */
export async function openVideo(
  job: FileJob,
  input: FileJobInput,
  inputIndex: number,
  notes: Set<string>,
): Promise<VideoSource> {
  try {
    return await openAsIs(job, input, inputIndex);
  } catch (error: unknown) {
    const isCodec =
      error instanceof VideoRefusal &&
      error.errorCode === FileErrorCode.UNSUPPORTED_SOURCE &&
      !IMAGE_DEMUXERS.has(input.format);
    if (!isCodec) {
      throw error;
    }
    const copy = await readableCopy(job, input.path, inputIndex, 'video');
    if (!copy.ok) {
      return copy.reason === 'nothing'
        ? refuse(FileErrorCode.UNSUPPORTED_SOURCE, { check: 'codec' })
        : refuseFailedTool(copy.result, FileErrorCode.SOURCE_CORRUPT);
    }
    // Sound was asked for and none of it can be read: that is the codec, not "no sound in the file".
    if (copy.notes.includes(SOUND_UNREADABLE_NOTE) && AUDIO_CODEC_ARGS.has(job.outputFormat)) {
      refuse(FileErrorCode.UNSUPPORTED_SOURCE, { check: 'codec' });
    }
    for (const note of copy.notes) {
      notes.add(note);
    }
    const bytes = await sizeOf(copy.path);
    return openAsIs(job, { path: copy.path, format: FileFormat.MKV, bytes }, inputIndex);
  }
}
