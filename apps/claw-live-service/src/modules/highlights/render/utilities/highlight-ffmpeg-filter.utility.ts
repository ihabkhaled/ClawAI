import {
  HIGHLIGHT_RENDER_BLUR_DIVISOR,
  HIGHLIGHT_RENDER_BLUR_FILTER,
} from '../constants/highlight-render.constants';
import {
  HIGHLIGHT_FFMPEG_GRAPH_PATH_PATTERN,
  HIGHLIGHT_LOUDNESS_TARGET,
} from '../constants/highlight-ffmpeg.constants';
import { HIGHLIGHT_FOCUS_CENTRE } from '../constants/highlight-focus.constants';
import { HighlightRenderLayout } from '../enums/highlight-render-layout.enum';
import type {
  HighlightLoudnessMeasurement,
  HighlightRenderGeometry,
} from '../types/highlight-render.types';

// The filter graph is built from enums, numbers this service computed and one checked path. No
// title, caption, transcript or other outside text is ever part of it: captions reach ffmpeg only
// through the ASS file, and `drawtext` is never used.

/** A path as the graph takes it. Throws on any character the filter syntax could read. */
export function highlightFilterPath(path: string): string {
  const forward = path.replaceAll('\\', '/');
  if (!HIGHLIGHT_FFMPEG_GRAPH_PATH_PATTERN.test(forward)) {
    throw new RangeError('a caption path with a character the filter graph cannot carry');
  }
  // Only a Windows drive letter has a colon; it needs both levels of ffmpeg escaping.
  return forward.replace(':', String.raw`\\:`);
}

/** Square pixels first, so an anamorphic source keeps its real shape. */
function squarePixels(): string {
  return 'scale=trunc(iw*sar/2)*2:ih,setsar=1';
}

function fitInside(width: number, height: number): string {
  return `scale=${String(width)}:${String(height)}:force_original_aspect_ratio=decrease:force_divisible_by=2`;
}

/**
 * From the first video stream to a `width`x`height` picture, without a final label. `prefix` is the
 * first filter (a frame rate or a frame picker).
 */
function layoutChain(geometry: HighlightRenderGeometry, prefix: string): string {
  const { width, height, layout } = geometry;
  const start = `[0:v:0]${prefix},${squarePixels()}`;
  if (layout === HighlightRenderLayout.PASSTHROUGH) {
    return `${start},${fitInside(width, height)},pad=${String(width)}:${String(height)}:(ow-iw)/2:(oh-ih)/2,setsar=1`;
  }
  if (layout === HighlightRenderLayout.CROP) {
    const { x, y } = geometry.focus ?? HIGHLIGHT_FOCUS_CENTRE;
    return `${start},scale=${String(width)}:${String(height)}:force_original_aspect_ratio=increase:force_divisible_by=2,crop=${String(width)}:${String(height)}:(iw-ow)*${x.toFixed(4)}:(ih-oh)*${y.toFixed(4)},setsar=1`;
  }
  const blurWidth = String(Math.round(width / HIGHLIGHT_RENDER_BLUR_DIVISOR / 2) * 2);
  const blurHeight = String(Math.round(height / HIGHLIGHT_RENDER_BLUR_DIVISOR / 2) * 2);
  return [
    `${start},split=2[bg][fg]`,
    `[bg]scale=${blurWidth}:${blurHeight}:force_original_aspect_ratio=increase,crop=${blurWidth}:${blurHeight},${HIGHLIGHT_RENDER_BLUR_FILTER},scale=${String(width)}:${String(height)},setsar=1[back]`,
    `[fg]${fitInside(width, height)},setsar=1[front]`,
    '[back][front]overlay=(W-w)/2:(H-h)/2',
  ].join(';');
}

/** The video side, ending in `[v]`. Captions are burned last, on the finished frame. */
export function highlightVideoGraph(
  geometry: HighlightRenderGeometry,
  assPath: string | null,
): string {
  const captions =
    assPath === null ? '' : `,ass=filename=${highlightFilterPath(assPath)}:shaping=complex`;
  return `${layoutChain(geometry, `fps=${String(geometry.fps)}`)},format=yuv420p${captions}[v]`;
}

/**
 * One representative frame of the clip, ending in `[v]`: `frames` candidates spread over the clip,
 * of which ffmpeg's `thumbnail` filter keeps the most typical one (not a black or flash frame).
 */
export function highlightThumbnailGraph(
  geometry: HighlightRenderGeometry,
  durationMs: number,
  frames: number,
): string {
  const picker = `fps=${String(frames * 1000)}/${String(Math.round(durationMs))},thumbnail=n=${String(frames)}`;
  return `${layoutChain(geometry, picker)},format=yuvj420p[v]`;
}

function loudnessValue(value: number): string {
  return value.toFixed(2);
}

/** The audio side, ending in `[a]`. Without a measurement the level is left alone. */
export function highlightAudioGraph(measurement: HighlightLoudnessMeasurement | null): string {
  const normalize =
    measurement === null
      ? ''
      : `loudnorm=${HIGHLIGHT_LOUDNESS_TARGET}:measured_I=${loudnessValue(measurement.integrated)}:measured_TP=${loudnessValue(measurement.truePeak)}:measured_LRA=${loudnessValue(measurement.range)}:measured_thresh=${loudnessValue(measurement.threshold)}:offset=${loudnessValue(measurement.offset)}:linear=true,`;
  return `[0:a:0]${normalize}aresample=48000[a]`;
}
