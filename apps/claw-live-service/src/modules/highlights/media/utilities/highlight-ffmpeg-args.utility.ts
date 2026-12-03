// Builds every ffmpeg and ffprobe argument list of Highlight Studio. Each input goes through
// `highlightFfmpegInput`, which limits it to local files and real container formats. Values are
// numbers this code checked and paths it built: no user or model text reaches an argument.

import {
  HIGHLIGHT_AUDIO_MAX_BYTES,
  HIGHLIGHT_AUDIO_SAMPLE_RATE,
  HIGHLIGHT_FFMPEG_FORMATS,
  HIGHLIGHT_FFMPEG_GLOBAL_ARGS,
  HIGHLIGHT_FFMPEG_PROTOCOLS,
  HIGHLIGHT_FFPROBE_ENTRIES,
  HIGHLIGHT_JPEG_QUALITY,
  HIGHLIGHT_UPLOAD_FFMPEG_FORMATS,
} from '../constants/highlight-ffmpeg.constants';
import {
  HIGHLIGHT_SCAN_AUDIO_FILTERS,
  HIGHLIGHT_SCAN_VIDEO_FILTERS,
} from '../constants/highlight-scan.constants';
import type { HighlightSheetLayout } from '../../contracts/types/highlight-media.types';

export function highlightSeconds(milliseconds: number): string {
  return (milliseconds / 1000).toFixed(3);
}

/** One input: the input options, the two whitelists, then `-i`. The only place `-i` is written. */
export function highlightFfmpegInput(
  path: string,
  options: readonly string[] = [],
  formats: string = HIGHLIGHT_FFMPEG_FORMATS,
): string[] {
  return [
    ...options,
    '-protocol_whitelist',
    HIGHLIGHT_FFMPEG_PROTOCOLS,
    '-format_whitelist',
    formats,
    '-i',
    path,
  ];
}

/** The probe of an uploaded video: the same arguments with the whitelist cut to mp4/mov and matroska/webm. */
export function highlightUploadFfprobeArgs(path: string): string[] {
  return [
    '-v',
    'error',
    '-show_entries',
    HIGHLIGHT_FFPROBE_ENTRIES,
    '-of',
    'json',
    ...highlightFfmpegInput(path, [], HIGHLIGHT_UPLOAD_FFMPEG_FORMATS),
  ];
}

export function highlightFfprobeArgs(path: string): string[] {
  return [
    '-v',
    'error',
    '-show_entries',
    HIGHLIGHT_FFPROBE_ENTRIES,
    '-of',
    'json',
    ...highlightFfmpegInput(path),
  ];
}

function rangeOptions(startMs: number, endMs: number): string[] {
  return ['-ss', highlightSeconds(startMs), '-t', highlightSeconds(endMs - startMs)];
}

function head(logLevel: string, threads: number): string[] {
  return [
    ...HIGHLIGHT_FFMPEG_GLOBAL_ARGS,
    '-loglevel',
    logLevel,
    '-filter_threads',
    String(threads),
    '-filter_complex_threads',
    String(threads),
  ];
}

/** 16 kHz mono PCM WAV of the whole track, or of one range. */
export function highlightAudioArgs(
  source: string,
  output: string,
  threads: number,
  range: { startMs: number; endMs: number } | null,
): string[] {
  const options = ['-threads', String(threads)];
  const seek = range === null ? [] : rangeOptions(range.startMs, range.endMs);
  return [
    ...head('error', threads),
    ...highlightFfmpegInput(source, [...options, ...seek]),
    ...['-map', '0:a:0', '-vn', '-sn', '-dn'],
    ...['-ac', '1', '-ar', String(HIGHLIGHT_AUDIO_SAMPLE_RATE), '-c:a', 'pcm_s16le'],
    ...['-fs', String(HIGHLIGHT_AUDIO_MAX_BYTES), '-f', 'wav', '-y', output],
  ];
}

/** One JPEG at `atMs`, `width` pixels wide. */
export function highlightFrameArgs(
  source: string,
  output: string,
  threads: number,
  atMs: number,
  width: number,
): string[] {
  return [
    ...head('error', threads),
    ...highlightFfmpegInput(source, ['-threads', String(threads), '-ss', highlightSeconds(atMs)]),
    ...['-map', '0:v:0', '-an', '-sn', '-dn', '-frames:v', '1'],
    ...['-vf', `scale=${String(width)}:-2`, '-q:v', String(HIGHLIGHT_JPEG_QUALITY)],
    ...['-c:v', 'mjpeg', '-f', 'image2', '-update', '1', '-y', output],
  ];
}

/** Sample, fit into the cell (letterboxed, ratio kept), tile. Numbers only. */
export function highlightSheetFilters(layout: HighlightSheetLayout): string {
  const { fps, columns, rows, cellWidth, cellHeight } = layout;
  const cell = `${String(cellWidth)}:${String(cellHeight)}`;
  return [
    `fps=${String(fps)}`,
    `scale=${cell}:force_original_aspect_ratio=decrease`,
    `pad=${cell}:(ow-iw)/2:(oh-ih)/2`,
    'format=yuvj420p',
    `tile=${String(columns)}x${String(rows)}`,
  ].join(',');
}

/** The sheet output: numbered JPEGs from 0, under their partial names. */
function sheetOutput(label: string, pattern: string): string[] {
  return [
    ...['-map', label, '-fps_mode', 'vfr', '-c:v', 'mjpeg'],
    ...['-q:v', String(HIGHLIGHT_JPEG_QUALITY), '-start_number', '0'],
    ...['-f', 'image2', '-y', pattern],
  ];
}

/** The dense pass: sheets of one window, decoded from `startMs` to `endMs` only. */
export function highlightSheetArgs(
  source: string,
  outputPattern: string,
  threads: number,
  range: { startMs: number; endMs: number },
  layout: HighlightSheetLayout,
): string[] {
  const options = ['-threads', String(threads), ...rangeOptions(range.startMs, range.endMs)];
  return [
    ...head('error', threads),
    ...highlightFfmpegInput(source, options),
    '-filter_complex',
    `[0:v:0]${highlightSheetFilters(layout)}[sheet]`,
    ...sheetOutput('[sheet]', outputPattern),
  ];
}

/** The filtergraph of the SCAN decode. */
export function highlightScanGraph(hasAudio: boolean, sheets: HighlightSheetLayout | null): string {
  const video =
    sheets === null
      ? [`[0:v:0]${HIGHLIGHT_SCAN_VIDEO_FILTERS}[video]`]
      : [
          '[0:v:0]split=2[measured][sampled]',
          `[measured]${HIGHLIGHT_SCAN_VIDEO_FILTERS}[video]`,
          `[sampled]${highlightSheetFilters(sheets)}[sheet]`,
        ];
  const audio = hasAudio ? [`[0:a:0]${HIGHLIGHT_SCAN_AUDIO_FILTERS}[audio]`] : [];
  return [...video, ...audio].join(';');
}

/** One decode of the range: the measurements on stderr and, with `sheets`, the sweep sheets. */
export function highlightScanArgs(request: {
  source: string;
  threads: number;
  startMs: number;
  endMs: number;
  hasAudio: boolean;
  sheets: { layout: HighlightSheetLayout; outputPattern: string } | null;
}): string[] {
  const { source, threads, startMs, endMs, hasAudio, sheets } = request;
  const options = ['-threads', String(threads), ...rangeOptions(startMs, endMs)];
  return [
    ...head('info', threads),
    ...highlightFfmpegInput(source, options),
    '-filter_complex',
    highlightScanGraph(hasAudio, sheets?.layout ?? null),
    ...['-map', '[video]', '-f', 'null', '-'],
    ...(hasAudio ? ['-map', '[audio]', '-f', 'null', '-'] : []),
    ...(sheets === null ? [] : sheetOutput('[sheet]', sheets.outputPattern)),
  ];
}
