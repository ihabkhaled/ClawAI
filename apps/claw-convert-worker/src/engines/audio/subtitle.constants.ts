/** Bold, italic and underline: the only markup SRT and VTT both have. */
export const SHARED_TAG = /<\/?[biu]>/gu;
/** Any tag. A `<` with no `>` behind it, as in `I <3 you`, is a word. */
export const TAG = /<([^<>]*)>/gu;
export const SRT_TAG = /<\/?(?:font[^<>]*|[biu])>/giu;
/** `{\an8}` and friends: places and effects of another subtitle format, found in many SRT files. */
export const SRT_EFFECT = /\{\\[^{}]*\}/gu;
/** The character names WebVTT knows. */
export const SUBTITLE_ENTITIES: ReadonlyMap<string, string> = new Map([
  ['&amp;', '&'],
  ['&lt;', '<'],
  ['&gt;', '>'],
  ['&nbsp;', '\u00A0'],
  ['&lrm;', '\u200E'],
  ['&rlm;', '\u200F'],
]);
