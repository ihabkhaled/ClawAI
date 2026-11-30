/**
 * How far under a long-prompt threshold a HOLD already uses the tier rates, in percent of the
 * threshold. The prompt count before a call is estimated at about four characters per token, which
 * under-counts Arabic and CJK text, and a charge can never exceed its hold: an under-sized hold is
 * the platform paying the difference.
 */
export const LONG_CONTEXT_HOLD_MARGIN_PERCENT = 20;
