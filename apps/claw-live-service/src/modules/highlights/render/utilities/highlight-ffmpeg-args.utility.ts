import {
  HIGHLIGHT_AUDIO_CODEC_ARGS,
  HIGHLIGHT_CLEAN_OUTPUT_ARGS,
  HIGHLIGHT_FFMPEG_BASE_ARGS,
  HIGHLIGHT_FFMPEG_INPUT_GUARD,
  HIGHLIGHT_FFMPEG_SILENCE_SOURCE,
  HIGHLIGHT_LOUDNESS_TARGET,
  HIGHLIGHT_THUMBNAIL_CANDIDATE_FRAMES,
  HIGHLIGHT_VIDEO_CODEC_ARGS,
} from '../constants/highlight-ffmpeg.constants';
import {
  HIGHLIGHT_FOCUS_FRAMES,
  HIGHLIGHT_FOCUS_HEIGHT,
  HIGHLIGHT_FOCUS_WIDTH,
} from '../constants/highlight-focus.constants';
import { HIGHLIGHT_RENDER_MAX_FILE_BYTES } from '../constants/highlight-render.constants';
import type {
  HighlightCutRange,
  HighlightFocusArgsInput,
  HighlightLoudnessArgsInput,
  HighlightThumbnailArgsInput,
  HighlightVideoArgsInput,
} from '../types/highlight-render.types';
import {
  highlightAudioGraph,
  highlightThumbnailGraph,
  highlightVideoGraph,
} from './highlight-ffmpeg-filter.utility';

// Arguments are an array and never pass through a shell. Paths are built by this service from
// validated ids and fixed names.

function seconds(milliseconds: number): string {
  return (milliseconds / 1000).toFixed(3);
}

/** The guarded source input, cut with `-ss`/`-t` before `-i` (exact, because it is re-encoded). */
function sourceInput(sourcePath: string, cut: HighlightCutRange, threads: number): string[] {
  return [
    ...['-threads', String(threads), ...HIGHLIGHT_FFMPEG_INPUT_GUARD],
    ...['-ss', seconds(cut.startMs), '-t', seconds(cut.durationMs), '-i', sourcePath],
  ];
}

function filterThreads(threads: number): string[] {
  return ['-filter_threads', String(threads), '-filter_complex_threads', String(threads)];
}

export function highlightVideoArgs(input: HighlightVideoArgsInput): string[] {
  const { geometry, cut, threads, hasAudio } = input;
  const silence = hasAudio
    ? []
    : ['-f', 'lavfi', '-t', seconds(cut.durationMs), '-i', HIGHLIGHT_FFMPEG_SILENCE_SOURCE];
  const video = highlightVideoGraph(geometry, input.assPath);
  const graph = hasAudio ? `${video};${highlightAudioGraph(input.loudness)}` : video;
  return [
    ...HIGHLIGHT_FFMPEG_BASE_ARGS,
    ...['-loglevel', 'error', '-progress', 'pipe:2', '-y'],
    ...filterThreads(threads),
    ...sourceInput(input.sourcePath, cut, threads),
    ...silence,
    ...['-filter_complex', graph, '-map', '[v]', '-map', hasAudio ? '[a]' : '1:a:0'],
    ...HIGHLIGHT_VIDEO_CODEC_ARGS,
    ...['-g', String(geometry.fps * 2)],
    ...['-maxrate', geometry.tier.maxRate, '-bufsize', geometry.tier.bufferSize],
    ...HIGHLIGHT_AUDIO_CODEC_ARGS,
    ...HIGHLIGHT_CLEAN_OUTPUT_ARGS,
    ...['-threads', String(threads), '-t', seconds(cut.durationMs)],
    ...['-fs', HIGHLIGHT_RENDER_MAX_FILE_BYTES, '-movflags', '+faststart'],
    // The output is a `.part-<generation>` file, so the container is named explicitly.
    ...['-f', 'mp4', input.outputPath],
  ];
}

/** One JPEG of the clip, taken from the source: it never carries burned-in captions. */
export function highlightThumbnailArgs(input: HighlightThumbnailArgsInput): string[] {
  const graph = highlightThumbnailGraph(
    input.geometry,
    input.cut.durationMs,
    HIGHLIGHT_THUMBNAIL_CANDIDATE_FRAMES,
  );
  return [
    ...HIGHLIGHT_FFMPEG_BASE_ARGS,
    ...['-loglevel', 'error', '-y'],
    ...filterThreads(input.threads),
    ...sourceInput(input.sourcePath, input.cut, input.threads),
    ...['-filter_complex', graph, '-map', '[v]', '-an', ...HIGHLIGHT_CLEAN_OUTPUT_ARGS],
    ...['-frames:v', '1', '-c:v', 'mjpeg', '-q:v', String(input.quality)],
    ...['-f', 'mjpeg', input.outputPath],
  ];
}

/** A few tiny grey frames spread over the clip, as raw bytes: what the crop position is read from. */
export function highlightFocusArgs(input: HighlightFocusArgsInput): string[] {
  const rate = `${String(HIGHLIGHT_FOCUS_FRAMES * 1000)}/${String(Math.round(input.cut.durationMs))}`;
  const filter = `fps=${rate},scale=${String(HIGHLIGHT_FOCUS_WIDTH)}:${String(HIGHLIGHT_FOCUS_HEIGHT)},format=gray`;
  return [
    ...HIGHLIGHT_FFMPEG_BASE_ARGS,
    ...['-loglevel', 'error', '-y'],
    ...sourceInput(input.sourcePath, input.cut, input.threads),
    ...['-an', '-sn', '-dn', '-map', '0:v:0', '-vf', filter],
    ...['-frames:v', String(HIGHLIGHT_FOCUS_FRAMES), '-f', 'rawvideo', input.outputPath],
  ];
}

/** The first loudness pass: it decodes the audio only and writes nothing. */
export function highlightLoudnessArgs(input: HighlightLoudnessArgsInput): string[] {
  return [
    ...HIGHLIGHT_FFMPEG_BASE_ARGS,
    // loudnorm prints its result at the info level.
    ...['-loglevel', 'info'],
    ...sourceInput(input.sourcePath, input.cut, input.threads),
    ...['-vn', '-sn', '-dn', '-map', '0:a:0'],
    ...['-af', `loudnorm=${HIGHLIGHT_LOUDNESS_TARGET}:print_format=json`, '-f', 'null', '-'],
  ];
}
