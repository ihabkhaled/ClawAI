import { HighlightClipFraming, HighlightRenditionAspect } from '@claw/shared-types';

import {
  HIGHLIGHT_RENDER_ASPECT_TOLERANCE,
  HIGHLIGHT_RENDER_DEFAULT_FPS,
  HIGHLIGHT_RENDER_END_SLACK_MS,
  HIGHLIGHT_RENDER_FPS_CHOICES,
  HIGHLIGHT_RENDER_FULL_HD,
  HIGHLIGHT_RENDER_FULL_HD_MIN_SOURCE_SIDE,
  HIGHLIGHT_RENDER_HD,
  HIGHLIGHT_RENDER_MAX_CLIP_MS,
  HIGHLIGHT_RENDER_MAX_TIMEOUT_MS,
  HIGHLIGHT_RENDER_MIN_CLIP_MS,
  HIGHLIGHT_RENDER_MIN_TIMEOUT_MS,
  HIGHLIGHT_RENDER_PAL_FPS,
  HIGHLIGHT_RENDER_PAL_MAX_FPS,
  HIGHLIGHT_RENDER_PAL_MIN_FPS,
  HIGHLIGHT_RENDER_TIMEOUT_PER_SOURCE_MS,
} from '../constants/highlight-render.constants';
import { HighlightRenderLayout } from '../enums/highlight-render-layout.enum';
import type {
  HighlightCutRange,
  HighlightFrameSize,
  HighlightGeometryInput,
  HighlightRenderGeometry,
  HighlightRenderTier,
} from '../types/highlight-render.types';

export function highlightRenderFps(sourceFps: number | null): number {
  if (sourceFps === null || !Number.isFinite(sourceFps) || sourceFps <= 0) {
    return HIGHLIGHT_RENDER_DEFAULT_FPS;
  }
  if (sourceFps >= HIGHLIGHT_RENDER_PAL_MIN_FPS && sourceFps <= HIGHLIGHT_RENDER_PAL_MAX_FPS) {
    return HIGHLIGHT_RENDER_PAL_FPS;
  }
  let best = HIGHLIGHT_RENDER_DEFAULT_FPS;
  for (const choice of HIGHLIGHT_RENDER_FPS_CHOICES) {
    if (Math.abs(choice - sourceFps) < Math.abs(best - sourceFps)) best = choice;
  }
  return best;
}

function highlightFrameSize(
  aspect: HighlightRenditionAspect,
  tier: HighlightRenderTier,
): HighlightFrameSize {
  if (aspect === HighlightRenditionAspect.SQUARE) {
    return { width: tier.shortSide, height: tier.shortSide };
  }
  return aspect === HighlightRenditionAspect.PORTRAIT
    ? { width: tier.shortSide, height: tier.longSide }
    : { width: tier.longSide, height: tier.shortSide };
}

/**
 * The output picture. Sizes come only from the two fixed tiers, so they are even and in bounds.
 * A wrong probe (a rotated phone video reports its stored shape) can only pick the other layout or
 * place a crop less well: the output size is always right.
 */
export function highlightRenderGeometry(input: HighlightGeometryInput): HighlightRenderGeometry {
  const { sourceWidth, sourceHeight, aspect } = input;
  const known =
    sourceWidth !== null && sourceHeight !== null && sourceWidth > 0 && sourceHeight > 0;
  const fullHd =
    known &&
    Math.min(sourceWidth, sourceHeight) >= HIGHLIGHT_RENDER_FULL_HD_MIN_SOURCE_SIDE &&
    input.maxOutputHeight >= HIGHLIGHT_RENDER_FULL_HD.shortSide;
  const tier = fullHd ? HIGHLIGHT_RENDER_FULL_HD : HIGHLIGHT_RENDER_HD;
  const size = highlightFrameSize(aspect, tier);
  const target = size.width / size.height;
  const matches =
    known &&
    Math.abs(sourceWidth / sourceHeight - target) / target <= HIGHLIGHT_RENDER_ASPECT_TOLERANCE;
  const geometry = { ...size, tier, fps: highlightRenderFps(input.sourceFps) };
  if (matches) return { ...geometry, layout: HighlightRenderLayout.PASSTHROUGH };
  // A crop needs the source's shape; without it the whole picture is kept.
  if (known && input.framing === HighlightClipFraming.FILL) {
    return {
      ...geometry,
      layout: HighlightRenderLayout.CROP,
      sourceAspect: sourceWidth / sourceHeight,
    };
  }
  return { ...geometry, layout: HighlightRenderLayout.FIT_BLUR };
}

/**
 * The range to cut, or null when the clip's stored times cannot be rendered. An end a little past
 * the source is cut to the source.
 */
export function highlightCutRange(
  startMs: number,
  endMs: number,
  sourceDurationMs: number,
): HighlightCutRange | null {
  if (!Number.isSafeInteger(startMs) || !Number.isSafeInteger(endMs) || startMs < 0) return null;
  if (endMs - startMs > HIGHLIGHT_RENDER_MAX_CLIP_MS) return null;
  if (endMs > sourceDurationMs + HIGHLIGHT_RENDER_END_SLACK_MS) return null;
  const durationMs = Math.min(endMs, sourceDurationMs) - startMs;
  return durationMs >= HIGHLIGHT_RENDER_MIN_CLIP_MS ? { startMs, durationMs } : null;
}

/** The wall-clock limit of one encode. */
export function highlightRenderTimeoutMs(durationMs: number): number {
  return Math.min(
    HIGHLIGHT_RENDER_MAX_TIMEOUT_MS,
    Math.max(HIGHLIGHT_RENDER_MIN_TIMEOUT_MS, durationMs * HIGHLIGHT_RENDER_TIMEOUT_PER_SOURCE_MS),
  );
}
