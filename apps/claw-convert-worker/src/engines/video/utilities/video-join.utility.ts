import { FileErrorCode, FileLossNote } from '@claw/shared-types';

import { FFMPEG_THREADS, IMAGE_DEMUXERS, JOIN_FPS } from '../constants/video.constants';
import type { VideoContext, VideoPlan, VideoProduct, VideoSource } from '../types/video.types';
import { scratchPath } from './video-files.utility';
import {
  chained,
  clearFilters,
  encoderArgs,
  longSide,
  squareFilters,
  toneFilters,
} from './video-filter.utility';
import { outputArgs } from './video-encode.utility';
import { inputArgs } from './video-probe.utility';
import { failedCheck, ffmpegOrRefuse, overLimit, refuse } from './video-refusal.utility';
import { verifiedOutput } from './video-verify.utility';

/** Joining normalises every clip, so only muting and metadata may go with it. */
export function assertJoinable(plan: VideoPlan): void {
  const others = Object.keys(plan).filter((key) => !['merge', 'mute', 'metadata'].includes(key));
  if (others.length > 0) {
    refuse(FileErrorCode.UNSUPPORTED_FORMAT);
  }
}

/** `order` holds 1-based input positions and must name every clip exactly once. */
export function joinOrder(
  sources: readonly VideoSource[],
  order: readonly number[] | undefined,
): VideoSource[] {
  if (order === undefined) {
    return [...sources];
  }
  const byPosition = new Map(sources.map((source) => [source.inputIndex + 1, source]));
  const picked = order.flatMap((position) => byPosition.get(position) ?? []);
  if (picked.length !== sources.length || new Set(order).size !== sources.length) {
    failedCheck('order');
  }
  return picked;
}

function even(value: number): number {
  return 2 * Math.round(value / 2);
}

/** The first clip decides the shape; others are fitted inside it with bars, never stretched. */
export function canvasOf(first: VideoSource, maxShortSide: number): [number, number] {
  const short = Math.min(first.width, first.height);
  const long = Math.max(first.width, first.height);
  const side = even(Math.min(short, maxShortSide));
  const other = Math.min(even((side * long) / short), longSide(maxShortSide));
  return first.width >= first.height ? [other, side] : [side, other];
}

function secondsOf(context: VideoContext, source: VideoSource): number {
  return IMAGE_DEMUXERS.has(source.format)
    ? context.settings.slideshowSecondsPerImage
    : source.durationSec;
}

export function joinGraph(
  context: VideoContext,
  sources: readonly VideoSource[],
  withSound: boolean,
): string {
  const [width, height] = canvasOf(
    sources[0] ?? refuse(FileErrorCode.SOURCE_MISSING),
    context.job.limits.maxVideoHeight,
  );
  const box = `${String(width)}:${String(height)}`;
  const chains: string[] = [];
  const pads: string[] = [];
  for (const [index, source] of sources.entries()) {
    const i = String(index);
    const seconds = String(secondsOf(context, source));
    const hold = IMAGE_DEMUXERS.has(source.format)
      ? [`tpad=stop_mode=clone:stop_duration=${seconds}`]
      : [];
    const picture = [
      ...clearFilters(source),
      ...squareFilters(source),
      `scale=${box}:force_original_aspect_ratio=decrease:force_divisible_by=2`,
      ...toneFilters(source),
      `pad=${box}:(ow-iw)/2:(oh-ih)/2`,
      'setsar=1',
      ...hold,
      `fps=${String(JOIN_FPS)}`,
      `trim=duration=${seconds}`,
      'setpts=PTS-STARTPTS',
      'format=yuv420p',
    ];
    chains.push(`[${i}:V:0]${chained(picture)}[v${i}]`);
    pads.push(`[v${i}]`);
    if (withSound) {
      // A silent clip gets silence, so the clips after it keep their sound in place.
      const from =
        source.audioCodec === null
          ? 'anullsrc=r=48000:cl=stereo,'
          : `[${i}:a:0]aresample=48000,aformat=channel_layouts=stereo,apad,`;
      chains.push(`${from}atrim=duration=${seconds},asetpts=PTS-STARTPTS[a${i}]`);
      pads.push(`[a${i}]`);
    }
  }
  const count = String(sources.length);
  const audio = withSound ? '1' : '0';
  const labels = withSound ? '[v][a]' : '[v]';
  return `${chains.join(';')};${pads.join('')}concat=n=${count}:v=1:a=${audio}${labels}`;
}

/** Several clips, or pictures, as one video. */
export async function joinVideos(
  context: VideoContext,
  sources: readonly VideoSource[],
): Promise<VideoProduct> {
  const { job, plan, settings } = context;
  if (sources.length > settings.maxMergeInputs) {
    overLimit('mergeInputs', sources.length, settings.maxMergeInputs);
  }
  const durationSec = sources.reduce((sum, source) => sum + secondsOf(context, source), 0);
  if (durationSec > job.limits.maxDurationSec) {
    overLimit('durationSec', durationSec, job.limits.maxDurationSec);
  }
  const withSound = !plan.mute && sources.some((source) => source.audioCodec !== null);
  const format = job.outputFormat;
  const target = scratchPath(job.scratchDir, 'joined', format);
  await ffmpegOrRefuse(job, [
    '-filter_complex_threads',
    '1',
    ...sources.flatMap((source) => [
      '-threads',
      FFMPEG_THREADS,
      ...inputArgs(source.path, source.format),
    ]),
    '-filter_complex',
    joinGraph(context, sources, withSound),
    '-map',
    '[v]',
    ...(withSound ? ['-map', '[a]'] : ['-an']),
    '-sn',
    ...encoderArgs(plan, format, null),
    ...outputArgs(context, format, target),
  ]);
  const output = await verifiedOutput(job, target, { format, durationSec });
  const isClear = sources.some((source) => source.clear);
  return {
    outputs: [output],
    lossNotes: [FileLossNote.QUALITY, ...(isClear ? [FileLossNote.TRANSPARENCY] : [])],
  };
}
