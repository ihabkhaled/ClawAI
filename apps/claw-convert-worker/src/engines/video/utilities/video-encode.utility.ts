import { FileErrorCode, type FileFormat, FileLossNote } from '@claw/shared-types';

import { ffmpegInput } from '../../../core/media/ffmpeg.utility';
import {
  COMPRESS_AUDIO_KBPS,
  FFMPEG_THREADS,
  MUXERS,
  MUXING_SHARE,
  RETRY_SHARE,
  SCALE_360_BELOW_KBPS,
  SCALE_480_BELOW_KBPS,
  SMALLER_SHARE,
} from '../constants/video.constants';
import type {
  EncodeRequest,
  Rendered,
  Span,
  VideoContext,
  VideoSource,
} from '../types/video.types';
import { scratchPath, sizeOf } from './video-files.utility';
import {
  audioFilters,
  canCopy,
  chained,
  encoderArgs,
  indexArgs,
  subtitleCodec,
  videoFilters,
} from './video-filter.utility';
import { ffmpegOrRefuse, refuse } from './video-refusal.utility';
import { verifiedOutput } from './video-verify.utility';

/** Reading options for one part of the source. `-ss` before `-i` is exact when re-encoding. */
export function spanInput(source: VideoSource, span: Span): string[] {
  const whole = span.start === 0 && span.end >= source.durationSec;
  const cut = whole ? [] : ['-ss', String(span.start), '-t', String(span.end - span.start)];
  return ['-threads', FFMPEG_THREADS, ...cut, ...ffmpegInput(source.path)];
}

/** Common end of every written file: no metadata unless asked, a length backstop, one muxer. */
export function outputArgs(context: VideoContext, format: FileFormat, target: string): string[] {
  const isKept = context.plan.metadata?.keep === true;
  const keep = isKept ? '0' : '-1';
  return [
    '-map_metadata',
    keep,
    '-map_chapters',
    keep,
    '-dn',
    '-threads',
    FFMPEG_THREADS,
    '-t',
    String(context.job.limits.maxDurationSec + 2),
    ...indexArgs(format, isKept),
    '-f',
    MUXERS.get(format) ?? refuse(FileErrorCode.UNSUPPORTED_FORMAT),
    `file:${target}`,
  ];
}

export function lengthOf(context: VideoContext, span: Span): number {
  return (span.end - span.start) / (context.plan.speed?.factor ?? 1);
}

function encodeArgs(context: VideoContext, request: EncodeRequest): string[] {
  const { plan, job } = context;
  const { source, subtitlePath } = request;
  const format = job.outputFormat;
  const muted = plan.mute !== undefined || source.audioCodec === null;
  const subtitles =
    subtitlePath === null ? ['-sn'] : ['-map', '1:0', '-c:s', subtitleCodec(format)];
  let codecs: string[];
  if (request.videoKbps === null && canCopy(plan, source, format, request.shortSide)) {
    codecs = ['-c:v', 'copy', '-c:a', 'copy'];
  } else {
    const sound = muted ? [] : audioFilters(plan, format);
    codecs = [
      '-vf',
      chained(videoFilters(plan, source, request.shortSide)),
      ...(sound.length > 0 ? ['-af', sound.join(',')] : []),
      ...encoderArgs(plan, format, request.videoKbps),
      ...(plan.compress ? ['-b:a', `${String(COMPRESS_AUDIO_KBPS)}k`] : []),
      '-pix_fmt',
      'yuv420p',
    ];
  }
  return [
    '-filter_threads',
    '1',
    ...spanInput(source, request.span),
    ...(subtitlePath === null ? [] : ffmpegInput(subtitlePath)),
    '-map',
    '0:V:0',
    ...(muted ? ['-an'] : ['-map', '0:a:0']),
    ...subtitles,
    ...codecs,
    ...outputArgs(context, format, request.target),
  ];
}

async function encode(context: VideoContext, request: EncodeRequest): Promise<void> {
  await ffmpegOrRefuse(context.job, encodeArgs(context, request));
}

/** Whether the written file kept the source picture and sound untouched. */
export function encodeLossNotes(context: VideoContext, request: EncodeRequest): FileLossNote[] {
  const { source } = request;
  const { plan, job } = context;
  const copied =
    request.videoKbps === null && canCopy(plan, source, job.outputFormat, request.shortSide);
  const dropped = source.extraStreams || source.subtitleCodecs.length > 0;
  return [
    ...(copied ? [] : [FileLossNote.QUALITY]),
    ...(dropped ? [FileLossNote.FORMATTING] : []),
    ...(source.clear ? [FileLossNote.TRANSPARENCY] : []),
  ];
}

async function delivered(context: VideoContext, request: EncodeRequest): Promise<Rendered> {
  const output = await verifiedOutput(context.job, request.target, {
    format: context.job.outputFormat,
    durationSec: lengthOf(context, request.span),
  });
  return { output, lossNotes: encodeLossNotes(context, request) };
}

function unreachable(targetBytes: number, durationSec: number): never {
  return refuse(FileErrorCode.TARGET_SIZE_UNREACHABLE, {
    targetBytes,
    durationSec: Math.ceil(durationSec),
  });
}

/** Two bit-rate attempts at the asked size; never delivers a file above it. */
async function compressToSize(
  context: VideoContext,
  request: EncodeRequest,
  targetBytes: number,
): Promise<Rendered> {
  const durationSec = lengthOf(context, request.span);
  const silent = context.plan.mute !== undefined || request.source.audioCodec === null;
  const budget = (targetBytes * 8 * MUXING_SHARE) / durationSec / 1000;
  let kbps = Math.floor(budget - (silent ? 0 : COMPRESS_AUDIO_KBPS));
  for (let attempt = 0; attempt < 2; attempt += 1) {
    if (kbps < context.settings.minVideoKbps) {
      break;
    }
    let shortSide = request.shortSide;
    // A size the user named is never changed to save bytes.
    if (!context.plan.resize && kbps < SCALE_480_BELOW_KBPS) {
      shortSide = Math.min(shortSide, kbps < SCALE_360_BELOW_KBPS ? 360 : 480);
    }
    const next = { ...request, videoKbps: kbps, shortSide };
    await encode(context, next);
    if ((await sizeOf(next.target)) <= targetBytes) {
      return delivered(context, next);
    }
    kbps = Math.floor(kbps * RETRY_SHARE);
  }
  return unreachable(targetBytes, durationSec);
}

/** One container file: a plain conversion, an edit, or a smaller copy. */
export async function renderVideo(
  context: VideoContext,
  source: VideoSource,
  span: Span,
  stem: string,
  subtitlePath: string | null,
): Promise<Rendered> {
  const request: EncodeRequest = {
    source,
    span,
    target: scratchPath(context.job.scratchDir, stem, context.job.outputFormat),
    subtitlePath,
    videoKbps: null,
    shortSide: context.job.limits.maxVideoHeight,
  };
  const { compress, ...others } = context.plan;
  if (!compress) {
    await encode(context, request);
    return delivered(context, request);
  }
  const { targetBytes } = compress;
  // Small enough already, so only what else was asked for is done; it may still grow it.
  const isSmall = targetBytes !== undefined && source.bytes <= targetBytes;
  if (isSmall || targetBytes === undefined) {
    const first = isSmall ? { ...context, plan: others } : context;
    await encode(first, request);
    const bytes = await sizeOf(request.target);
    if (isSmall ? bytes <= targetBytes : bytes < source.bytes) {
      return delivered(first, request);
    }
  }
  // "Make it smaller" with no number must actually be smaller.
  const target = targetBytes ?? Math.floor(source.bytes * SMALLER_SHARE);
  return compressToSize(context, request, target);
}
