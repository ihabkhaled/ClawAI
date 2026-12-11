import type { HighlightRenderTier } from '../types/highlight-render.types';

/** Re-rendering is not in the contracts yet, so every rendition is version 1. */
export const HIGHLIGHT_RENDER_VERSION = 1;
/** Stored in the rendition's spec; raise it when the output recipe changes. */
export const HIGHLIGHT_RENDERER_VERSION = 1;
/** One encode at a time per job: the worker has two CPUs. */
export const HIGHLIGHT_RENDER_CONCURRENCY = 1;
export const HIGHLIGHT_RENDER_UNIT_PREFIX = 'clip';

/** A source whose short side reaches this is rendered at 1080 (when the plan allows 1080). */
export const HIGHLIGHT_RENDER_FULL_HD_MIN_SOURCE_SIDE = 1000;
export const HIGHLIGHT_RENDER_FULL_HD: HighlightRenderTier = {
  shortSide: 1080,
  longSide: 1920,
  maxRate: '10M',
  bufferSize: '20M',
};
export const HIGHLIGHT_RENDER_HD: HighlightRenderTier = {
  shortSide: 720,
  longSide: 1280,
  maxRate: '6M',
  bufferSize: '12M',
};

export const HIGHLIGHT_RENDER_DEFAULT_FPS = 30;
/** Constant output rates. A faster source is brought down: 50 to 25, 60 to 30. */
export const HIGHLIGHT_RENDER_FPS_CHOICES: readonly number[] = [24, 25, 30];
export const HIGHLIGHT_RENDER_PAL_FPS = 25;
export const HIGHLIGHT_RENDER_PAL_MIN_FPS = 45;
export const HIGHLIGHT_RENDER_PAL_MAX_FPS = 55;

/** Source and output shapes closer than this (relative) need no blurred fill. */
export const HIGHLIGHT_RENDER_ASPECT_TOLERANCE = 0.03;
/** The blurred background is computed at a quarter of the output size, which is cheap. */
export const HIGHLIGHT_RENDER_BLUR_DIVISOR = 4;
export const HIGHLIGHT_RENDER_BLUR_FILTER = 'boxblur=8:2';

/** The longest range one render accepts: the clip ceiling plus a second of rounding. */
export const HIGHLIGHT_RENDER_MAX_CLIP_MS = 181_000;
export const HIGHLIGHT_RENDER_MIN_CLIP_MS = 1000;
/** A clip may end this far past the probed source duration (rounding); it is cut to the source. */
export const HIGHLIGHT_RENDER_END_SLACK_MS = 2000;
/** The finished file's duration must be this close to the clip's. A truncated file fails here. */
export const HIGHLIGHT_RENDER_DURATION_TOLERANCE_MS = 500;
export const HIGHLIGHT_RENDER_MAX_FILE_BYTES = '400M';

/** The wall-clock limit is ten times the clip's length, between these two. */
export const HIGHLIGHT_RENDER_TIMEOUT_PER_SOURCE_MS = 10;
export const HIGHLIGHT_RENDER_MIN_TIMEOUT_MS = 180_000;
export const HIGHLIGHT_RENDER_MAX_TIMEOUT_MS = 30 * 60_000;
export const HIGHLIGHT_RENDER_STALL_TIMEOUT_MS = 90_000;
export const HIGHLIGHT_THUMBNAIL_TIMEOUT_MS = 120_000;
export const HIGHLIGHT_LOUDNESS_TIMEOUT_MS = 180_000;

/** In-unit progress: the encode fills up to here, the thumbnail and the copy the rest. */
export const HIGHLIGHT_RENDER_PROGRESS_ENCODE_SHARE = 0.9;
export const HIGHLIGHT_RENDER_PROGRESS_THUMBNAIL = 0.95;

/** Fixed names inside one unit's temporary directory. */
export const HIGHLIGHT_RENDER_DIRECTORY_PREFIX = 'render-';
export const HIGHLIGHT_RENDER_VIDEO_FILE = 'video.mp4';
export const HIGHLIGHT_RENDER_THUMBNAIL_FILE = 'thumbnail.jpg';
export const HIGHLIGHT_RENDER_ASS_FILE = 'captions.ass';
export const HIGHLIGHT_RENDER_SRT_FILE = 'captions.srt';
export const HIGHLIGHT_RENDER_FOCUS_FILE = 'focus.gray';
