// Where a clip may be cut (06-selection.md, step 5). A cut is clean on a pause or a scene change;
// when none is near, the time is kept and the boundary is HARD.

/** The setup is taken this long before the observed moment starts. */
export const HIGHLIGHT_SETUP_LEAD_MS = 2_000;
export const HIGHLIGHT_START_SEARCH_BEFORE_MS = 4_000;
export const HIGHLIGHT_START_SEARCH_AFTER_MS = 1_500;
/** A clip never starts later than this before its payoff. */
export const HIGHLIGHT_START_BEFORE_PAYOFF_MS = 3_000;
export const HIGHLIGHT_END_SEARCH_BEFORE_MS = 1_000;
export const HIGHLIGHT_END_SEARCH_AFTER_MS = 5_000;
/** A clip never ends earlier than this after its payoff. */
export const HIGHLIGHT_END_AFTER_PAYOFF_MS = 2_000;

export const HIGHLIGHT_LEAD_PAD_MS = 150;
export const HIGHLIGHT_TAIL_PAD_MS = 300;
/** A gap between two transcript lines this long is a pause. */
export const HIGHLIGHT_SPEECH_PAUSE_MS = 300;

export const HIGHLIGHT_WEIGHT_SPEECH_EDGE = 1;
export const HIGHLIGHT_WEIGHT_CUT_IN_SILENCE = 0.9;
export const HIGHLIGHT_WEIGHT_SILENCE = 0.7;
export const HIGHLIGHT_WEIGHT_CUT_NO_SPEECH = 0.6;
export const HIGHLIGHT_PENALTY_PER_SECOND_MOVED = 0.1;
/** Cutting into the moment costs more than adding to it. */
export const HIGHLIGHT_PENALTY_INTO_MOMENT = 0.2;
