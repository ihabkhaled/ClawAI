// How long a caption stays on screen. Owner answer 11 (2026-12-13): short lines on the words, 2 to 3
// seconds each (a production clip burned cues of 4 to 10 seconds for four words).

/** The longest one cue lasts; a longer stretch of speech is cut into equal cues. */
// invariant(math): readers take in two short lines in about three seconds; longer cues stay up after the words end (owner answer 11, 2026-12-13).
export const HIGHLIGHT_CAPTION_CUE_MAX_MS = 3000;
/** A voiced run shorter than this is joined to the next one instead of getting a cue of its own. */
// invariant(math): a cue under one second flickers and cannot be read; shorter runs share a cue with their neighbour.
export const HIGHLIGHT_CAPTION_CUE_MIN_MS = 1000;
/** A measured silence at least this long is a place where one cue ends and the next starts. */
// invariant(unit): the speech pauses the transcript measures are tenths of a second; a quarter second is a breath a speaker takes between phrases.
export const HIGHLIGHT_CAPTION_CUE_BREAK_PAUSE_MS = 250;
