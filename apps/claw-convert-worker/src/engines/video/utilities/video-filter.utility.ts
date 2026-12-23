import { FileFormat, type FileOpType, FileQuality, FileResizeFit } from '@claw/shared-types';

import {
  COPY_CODECS,
  H264_CRF,
  HDR_REFERENCE_WHITE,
  LONG_SIDE_RATIO,
  MIN_ATEMPO,
  MP4_FAMILY,
  OPUS_LAYOUTS,
  TRANSPOSE,
  VP9_CRF,
} from '../constants/video.constants';
import type { OpOf, PictureLook, PictureShape, VideoPlan, VideoSource } from '../types/video.types';
import { overLimit } from './video-refusal.utility';

export function longSide(shortSide: number): number {
  return 2 * Math.round((shortSide * LONG_SIDE_RATIO) / 2);
}

/** Never scales up; portrait and landscape both fit the "Np" box; even sides for the encoder. */
export function capFilter(shortSide: number): string {
  const long = String(longSide(shortSide));
  const short = String(shortSide);
  return [
    `scale=w='if(gte(iw,ih),min(iw,${long}),min(iw,${short}))'`,
    `h='if(gte(iw,ih),min(ih,${short}),min(ih,${long}))'`,
    'force_original_aspect_ratio=decrease',
    'force_divisible_by=2',
  ].join(':');
}

function even(value: number): number {
  return Math.max(2, value - (value % 2));
}

/** The picture's shape when it reaches the resize: cropped and turned. */
function shapeOf(plan: VideoPlan, source: PictureShape): PictureShape {
  const { width, height } = plan.crop ?? source;
  const turned = plan.rotate !== undefined && plan.rotate.degrees !== 180;
  return turned ? { width: height, height: width } : { width, height };
}

/** A size the user named. Above the cap it is refused with the number, not shrunk quietly. */
export function resizeFilter(
  resize: OpOf<FileOpType.RESIZE>,
  shortSide: number,
  shape: PictureShape,
): string {
  const sides = [resize.width, resize.height].filter((side) => side !== undefined);
  const long = longSide(shortSide);
  if (Math.max(...sides) > long) {
    overLimit('pixelsPerSide', Math.max(...sides), long);
  }
  // With one side named, the other follows the picture's own shape.
  const across = resize.width ?? ((resize.height ?? 0) * shape.width) / shape.height;
  const down = resize.height ?? (across * shape.height) / shape.width;
  if (Math.min(across, down) > shortSide) {
    overLimit('videoHeight', Math.round(Math.min(across, down)), shortSide);
  }
  if (resize.width === undefined || resize.height === undefined) {
    const width = resize.width === undefined ? '-2' : String(even(resize.width));
    const height = resize.height === undefined ? '-2' : String(even(resize.height));
    return `scale=${width}:${height},${capFilter(shortSide)}`;
  }
  const box = `${String(even(resize.width))}:${String(even(resize.height))}`;
  if (resize.fit === FileResizeFit.STRETCH) {
    return `scale=${box},setsar=1`;
  }
  if (resize.fit === FileResizeFit.COVER) {
    return `scale=${box}:force_original_aspect_ratio=increase,crop=${box},setsar=1`;
  }
  return `scale=${box}:force_original_aspect_ratio=decrease:force_divisible_by=2,pad=${box}:(ow-iw)/2:(oh-ih)/2,setsar=1`;
}

/** Square pixels, so that every later size means what a player shows. */
export function squareFilters(source: PictureLook): string[] {
  return source.stretched
    ? [`scale=${String(source.width)}:${String(source.height)}`, 'setsar=1']
    : [];
}

/** HDR brought back to ordinary colours; left alone it comes out pale and grey. */
export function toneFilters(source: PictureLook): string[] {
  return source.hdr
    ? [
        // Both HDR curves come with these colours; a file that forgets to say so is read the same.
        `zscale=pin=bt2020:min=bt2020nc:t=linear:npl=${String(HDR_REFERENCE_WHITE)}`,
        'format=gbrpf32le',
        'zscale=p=bt709',
        'tonemap=mobius:desat=0',
        'zscale=t=bt709:m=bt709:r=tv',
        'format=yuv420p',
      ]
    : [];
}

/** White behind the clear parts of a GIF, for outputs that cannot be clear. */
export function clearFilters(source: PictureLook): string[] {
  return source.clear
    ? [
        'split[over][under]',
        '[under]format=rgba,lutrgb=r=255:g=255:b=255:a=255[white]',
        '[white][over]overlay=format=auto',
      ]
    : [];
}

/** `filters` separated for ffmpeg: a comma inside a chain, a semicolon before a new one. */
export function chained(filters: readonly string[]): string {
  return filters.join(',').replaceAll(',[', ';[');
}

export function videoFilters(plan: VideoPlan, source: PictureLook, shortSide: number): string[] {
  const filters: string[] = [...clearFilters(source), ...squareFilters(source)];
  if (plan.crop) {
    const { width, height, x, y } = plan.crop;
    filters.push(`crop=${[width, height, x, y].map(String).join(':')}`);
  }
  if (plan.rotate) {
    filters.push(TRANSPOSE.get(plan.rotate.degrees) ?? 'null');
  }
  filters.push(
    plan.resize
      ? resizeFilter(plan.resize, shortSide, shapeOf(plan, source))
      : capFilter(shortSide),
    // After the resize: these are the slowest filters and count every pixel.
    ...toneFilters(source),
  );
  if (plan.speed) {
    filters.push(`setpts=PTS/${String(plan.speed.factor)}`);
  }
  return filters;
}

export function audioFilters(plan: VideoPlan, output: FileFormat): string[] {
  const filters: string[] = [];
  if (output === FileFormat.WEBM || output === FileFormat.OPUS) {
    filters.push(`aformat=channel_layouts=${OPUS_LAYOUTS}`);
  }
  if (plan.volume) {
    filters.push(`volume=${String(plan.volume.gainDb)}dB`);
  }
  let factor = plan.speed?.factor ?? 1;
  while (factor < MIN_ATEMPO) {
    filters.push(`atempo=${String(MIN_ATEMPO)}`);
    factor /= MIN_ATEMPO;
  }
  if (factor !== 1) {
    filters.push(`atempo=${String(factor)}`);
  }
  return filters;
}

function changesStreams(plan: VideoPlan): boolean {
  return [
    plan.trim,
    plan.split,
    plan.resize,
    plan.crop,
    plan.rotate,
    plan.speed,
    plan.volume,
    plan.compress,
  ].some((op) => op !== undefined);
}

/** True when the streams can move to the new container untouched. */
export function canCopy(
  plan: VideoPlan,
  source: VideoSource,
  output: FileFormat,
  shortSide: number,
): boolean {
  const codecs = COPY_CODECS.get(output);
  if (!codecs || changesStreams(plan)) {
    return false;
  }
  // Matroska and WebM lose the note that tells a player to turn the picture.
  if (source.clear || (source.turned && !MP4_FAMILY.has(output))) {
    return false;
  }
  const fits =
    Math.min(source.width, source.height) <= shortSide &&
    Math.max(source.width, source.height) <= longSide(shortSide);
  return (
    fits &&
    codecs.video.has(source.videoCodec) &&
    (source.audioCodec === null || codecs.audio.has(source.audioCodec))
  );
}

export function encoderArgs(
  plan: VideoPlan,
  output: FileFormat,
  videoKbps: number | null,
): string[] {
  const quality = plan.compress ? (plan.compress.quality ?? FileQuality.MEDIUM) : FileQuality.HIGH;
  const kbps = `${String(videoKbps)}k`;
  const bitRate = ['-b:v', kbps, '-maxrate', kbps, '-bufsize', kbps];
  if (output === FileFormat.WEBM) {
    const rate = videoKbps === null ? ['-crf', String(VP9_CRF.get(quality)), '-b:v', '0'] : bitRate;
    return [
      '-c:v',
      'libvpx-vp9',
      // Six times faster than `good` at the same size and likeness: a minute must fit the job's time.
      '-deadline',
      'realtime',
      '-cpu-used',
      '6',
      '-row-mt',
      '1',
      '-tile-columns',
      '2',
      ...rate,
      '-c:a',
      'libopus',
    ];
  }
  const rate = videoKbps === null ? ['-crf', String(H264_CRF.get(quality))] : bitRate;
  return ['-c:v', 'libx264', '-preset', 'veryfast', ...rate, '-c:a', 'aac'];
}

/** Starts playing before it is all there; a phone's own tags survive only when they are named. */
export function indexArgs(output: FileFormat, keepTags: boolean): string[] {
  return MP4_FAMILY.has(output)
    ? ['-movflags', `+faststart${keepTags ? '+use_metadata_tags' : ''}`]
    : [];
}

/** Copied where the track holds the file's own text: rewriting it drops words such as `<3`. */
export function subtitleCodec(output: FileFormat): string {
  return MP4_FAMILY.has(output) ? 'mov_text' : 'copy';
}
