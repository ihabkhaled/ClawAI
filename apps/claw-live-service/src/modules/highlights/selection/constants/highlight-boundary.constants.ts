// Where a clip may be cut (06-selection.md, step 5). A clean cut is between two sentences of the
// transcript, or on a measured pause or scene change where nobody is speaking. Never inside speech
// while another place fits the wanted length.

/** The setup is taken this long before the observed moment starts. */
export const HIGHLIGHT_SETUP_LEAD_MS = 2_000;
/** A clip is aimed to start at least this long before its payoff and end this long after it. */
export const HIGHLIGHT_START_BEFORE_PAYOFF_MS = 3_000;
export const HIGHLIGHT_END_AFTER_PAYOFF_MS = 2_000;
/** Closer to the payoff than this on either side is a poor cut, though still a clean one. */
export const HIGHLIGHT_PAYOFF_MARGIN_MS = 1_000;
export const HIGHLIGHT_PENALTY_NEAR_PAYOFF_MS = 4_000;

export const HIGHLIGHT_LEAD_PAD_MS = 150;
export const HIGHLIGHT_TAIL_PAD_MS = 300;

/**
 * What a place costs, in milliseconds of distance from where the clip was aimed: a second that cuts
 * into the moment counts twice, and adding after the moment is a little cheaper than before it.
 */
export const HIGHLIGHT_COST_INTO_MOMENT = 2;
export const HIGHLIGHT_COST_EARLIER_START = 1;
export const HIGHLIGHT_COST_LATER_END = 0.8;
/**
 * A sentence end on a pause shorter than this is wrong about twice as often (ADR-247: on a real
 * unscripted talk 32% of such places missed on both sides, 9% of longer ones), so a longer pause up
 * to this much further from the aimed second is taken instead.
 */
export const HIGHLIGHT_SHORT_PAUSE_MS = 450;
export const HIGHLIGHT_PENALTY_SHORT_PAUSE_MS = 3_000;
/** In a cut that must fall in speech, a breath that ends no sentence costs this much. */
export const HIGHLIGHT_PENALTY_BREATH_MS = 5_000;
/** A scene change or a silence outside speech is clean, but a sentence boundary is better. */
export const HIGHLIGHT_PENALTY_SIGNAL_POINT_MS = 500;
/** The aimed second itself, when nobody speaks there: not mid-sentence, but not measured. */
export const HIGHLIGHT_PENALTY_FREE_POINT_MS = 6_000;

/** A judge's suggested edge moves only to a clean place this close to what it asked for. */
export const HIGHLIGHT_MOVE_SEARCH_MS = 2_500;

/** A cut may touch an outro or sponsor sentence by this much (its time is an estimate). */
export const HIGHLIGHT_PROMO_TOLERANCE_MS = 200;
