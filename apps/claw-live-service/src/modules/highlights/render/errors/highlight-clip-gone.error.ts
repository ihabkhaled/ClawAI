/**
 * The clip was removed while it rendered. Thrown inside the charged work, so the hold is released
 * and nothing is charged.
 */
export class HighlightClipGoneError extends Error {
  constructor() {
    super('HIGHLIGHT_CLIP_GONE');
    this.name = 'HighlightClipGoneError';
  }
}
