import {
  HIGHLIGHT_CAPTION_CORRECTION_CALL_MAX_OUTPUT_TOKENS,
  HIGHLIGHT_CAPTION_CORRECTION_CALL_MAX_PROMPT_CHARS,
  HIGHLIGHT_CLIP_RESEARCH_CALL_MAX_OUTPUT_TOKENS,
  HIGHLIGHT_CLIP_RESEARCH_CALL_MAX_PROMPT_CHARS,
  HIGHLIGHT_OBSERVE_CALL_MAX_OUTPUT_TOKENS,
  HIGHLIGHT_OBSERVE_CALL_MAX_PROMPT_CHARS,
  HIGHLIGHT_OBSERVE_CALL_SHEETS,
  HIGHLIGHT_REHEAR_CALL_MAX_OUTPUT_TOKENS,
  HIGHLIGHT_REHEAR_CALL_MAX_PROMPT_CHARS,
} from '../../contracts/constants/highlight-model-call.constants';
import type { HighlightPlatformShare } from '../types/highlight-platform-estimate.types';
import type {
  HighlightCallSize,
  HighlightPlatformRates,
} from '../../contracts/types/highlight-pricing.types';

/** No platform price known: every platform line is priced at the lead pick's rate. */
export const HIGHLIGHT_NO_PLATFORM_RATES: HighlightPlatformRates = {
  text: null,
  vision: null,
  speech: null,
};

/** The size of each platform call the estimate prices, from the contract's constants. */
export const HIGHLIGHT_RESEARCH_CALL_SIZE: HighlightCallSize = {
  promptChars: HIGHLIGHT_CLIP_RESEARCH_CALL_MAX_PROMPT_CHARS,
  imageCount: 0,
  maxOutputTokens: HIGHLIGHT_CLIP_RESEARCH_CALL_MAX_OUTPUT_TOKENS,
};
export const HIGHLIGHT_CORRECTION_CALL_SIZE: HighlightCallSize = {
  promptChars: HIGHLIGHT_CAPTION_CORRECTION_CALL_MAX_PROMPT_CHARS,
  imageCount: 0,
  maxOutputTokens: HIGHLIGHT_CAPTION_CORRECTION_CALL_MAX_OUTPUT_TOKENS,
};
export const HIGHLIGHT_REHEAR_CALL_SIZE: HighlightCallSize = {
  promptChars: HIGHLIGHT_REHEAR_CALL_MAX_PROMPT_CHARS,
  imageCount: 0,
  maxOutputTokens: HIGHLIGHT_REHEAR_CALL_MAX_OUTPUT_TOKENS,
};
export const HIGHLIGHT_SWEEP_CALL_SIZE: HighlightCallSize = {
  promptChars: HIGHLIGHT_OBSERVE_CALL_MAX_PROMPT_CHARS,
  imageCount: HIGHLIGHT_OBSERVE_CALL_SHEETS,
  maxOutputTokens: HIGHLIGHT_OBSERVE_CALL_MAX_OUTPUT_TOKENS,
};

/** A call charged whole: the share of every step but the doubled OBSERVE sweep. */
export const HIGHLIGHT_WHOLE_CALL_SHARE: HighlightPlatformShare = {
  numerator: 1n,
  denominator: 1n,
};
