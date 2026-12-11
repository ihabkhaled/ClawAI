// Finding where to crop (FILL framing): a few tiny grey frames, no model.

export const HIGHLIGHT_FOCUS_FRAMES = 12;
export const HIGHLIGHT_FOCUS_WIDTH = 64;
export const HIGHLIGHT_FOCUS_HEIGHT = 36;
/** One grey frame: a byte per pixel. */
export const HIGHLIGHT_FOCUS_FRAME_BYTES = HIGHLIGHT_FOCUS_WIDTH * HIGHLIGHT_FOCUS_HEIGHT;
/** A pixel that changed since the last sample says more about the subject than a sharp edge. */
export const HIGHLIGHT_FOCUS_MOTION_WEIGHT = 2;
/** How much a window at the very edge is discounted against the same content in the middle. */
export const HIGHLIGHT_FOCUS_CENTRE_BIAS = 0.15;
export const HIGHLIGHT_FOCUS_CENTRE = { x: 0.5, y: 0.5 };
