import { FileErrorCode, type FileJobOutput } from '@claw/shared-types';

import { MEDIA_DECODERS, MEDIA_PROTOCOLS } from '../../core/constants/media.constants';
import { ffmpegInput } from '../../core/media/ffmpeg.utility';
import { FFMPEG_THREADS, JOIN_FPS, MUXERS } from '../video/constants/video.constants';
import { encoderArgs, indexArgs } from '../video/utilities/video-filter.utility';
import { inspectMedia } from '../video/utilities/video-probe.utility';
import { ffmpegOrRefuse, refuse } from '../video/utilities/video-refusal.utility';
import { verifiedOutput } from '../video/utilities/video-verify.utility';
import type { RenderRequest, SlideshowContext, Sound } from './slideshow.types';

function frameInput(filePath: string): string[] {
  return [
    ...['-threads', FFMPEG_THREADS, '-protocol_whitelist', MEDIA_PROTOCOLS],
    ...['-codec_whitelist', MEDIA_DECODERS],
    ...['-f', 'png_pipe', '-framerate', String(JOIN_FPS), '-i', `file:${filePath}`],
  ];
}

function soundInput(sound: Sound): string[] {
  return [
    ...['-threads', FFMPEG_THREADS],
    ...['-ss', String(sound.startSec), '-t', String(sound.lengthSec)],
    ...ffmpegInput(sound.path),
  ];
}

/** Holds every picture, joins them, and pads a short sound with silence to the video's end. */
export function slideshowGraph(request: RenderRequest): string {
  const chains = request.holds.map((hold, index) => {
    const i = String(index);
    const loop = `loop=loop=${String(hold - 1)}:size=1:start=0`;
    return `[${i}:v:0]${loop},setpts=N/(${String(JOIN_FPS)}*TB),setsar=1,format=yuv420p[v${i}]`;
  });
  const pads = request.holds.map((_, index) => `[v${String(index)}]`).join('');
  const count = String(request.holds.length);
  chains.push(`${pads}concat=n=${count}:v=1:a=0[v]`);
  if (request.sound !== null) {
    const sound = [
      'aresample=48000',
      'aformat=channel_layouts=stereo',
      'apad',
      `atrim=duration=${String(request.lengthSec)}`,
      'asetpts=PTS-STARTPTS',
    ];
    chains.push(`[${count}:a:0]${sound.join(',')}[a]`);
  }
  return chains.join(';');
}

export function slideshowArgs(context: SlideshowContext, request: RenderRequest): string[] {
  const format = context.job.outputFormat;
  const { sound } = request;
  return [
    ...['-filter_complex_threads', '1'],
    ...request.frames.flatMap((frame) => frameInput(frame)),
    ...(sound === null ? [] : soundInput(sound)),
    ...['-filter_complex', slideshowGraph(request), '-map', '[v]'],
    ...(sound === null ? ['-an'] : ['-map', '[a]']),
    '-sn',
    ...encoderArgs({}, format, null),
    ...indexArgs(format, false),
    ...['-pix_fmt', 'yuv420p', '-map_metadata', '-1', '-dn', '-threads', FFMPEG_THREADS],
    ...['-t', String(request.lengthSec)],
    ...['-f', MUXERS.get(format) ?? refuse(FileErrorCode.UNSUPPORTED_FORMAT)],
    `file:${request.target}`,
  ];
}

/** Writes the video, then reopens it: length, picture and (when asked for) sound must be there. */
export async function renderSlideshow(
  context: SlideshowContext,
  request: RenderRequest,
): Promise<FileJobOutput> {
  const { job } = context;
  await ffmpegOrRefuse(job, slideshowArgs(context, request));
  const output = await verifiedOutput(job, request.target, {
    format: job.outputFormat,
    durationSec: request.lengthSec,
  });
  if (request.sound !== null) {
    const media = await inspectMedia(job, output, 0);
    if (!media?.audioCodec) {
      refuse(FileErrorCode.VERIFY_FAILED, { check: 'sound' });
    }
  }
  return output;
}
