import { HIGHLIGHT_CAPTION_CORRECTION_CALL_ATTEMPTS } from '../../contracts/constants/highlight-model-call.constants';
import {
  HIGHLIGHT_CLIP_MAX_MS_CEILING,
  HIGHLIGHT_CLIP_MIN_MS_FLOOR,
} from '../../contracts/constants/highlight-limits.constants';
import type { HighlightEstimateInput } from '../../contracts/types/highlight-charge.types';
import type {
  HighlightCallSize,
  HighlightModelRate,
  HighlightPlatformRates,
} from '../../contracts/types/highlight-pricing.types';
import {
  highlightCaptionCorrectionBatches,
  highlightClipRehearCalls,
  highlightClipResearchCount,
  highlightExtraSweepRequests,
} from '../../contracts/utilities/highlight-platform-calls.utility';
import {
  HIGHLIGHT_CORRECTION_CALL_SIZE,
  HIGHLIGHT_REHEAR_CALL_SIZE,
  HIGHLIGHT_RESEARCH_CALL_SIZE,
  HIGHLIGHT_SWEEP_CALL_SIZE,
} from '../constants/highlight-platform-estimate.constants';
import type {
  HighlightPlatformCallQuote,
  HighlightPlatformLine,
  HighlightPlatformLines,
  HighlightPlatformQuote,
} from '../types/highlight-platform-estimate.types';
import { HighlightPlatformChargeCategory } from '../../contracts/enums/highlight-platform-charge-category.enum';
import { highlightCallMaxMicroUsd } from './highlight-call-cost.utility';

/** The calls a step makes and what one of them can cost at most: the one source of the quote and of the charge. */
function call(
  rate: HighlightModelRate,
  size: HighlightCallSize,
  lowCalls: number,
  highCalls: number,
): HighlightPlatformCallQuote {
  return { perCallMicroUsd: highlightCallMaxMicroUsd(rate, size), lowCalls, highCalls };
}

/**
 * Every platform call of the quality wave, sized and counted once: the estimate multiplies it out
 * (`highlightPlatformLines`) and the charge reserves one call's maximum and stops at the high total
 * (`HighlightPlatformChargeService`), so what a job can be charged never passes what it was quoted.
 * Every count comes from `contracts/utilities/highlight-platform-calls.utility.ts` (or the retry rule
 * the picks use), every size from the contract's constants. A step is priced at the first model of
 * its platform chain when that has an honest price, else at the lead pick's rate (`lead`).
 * `withRetries` is the picks' repair rule.
 */
export function highlightPlatformQuote(
  input: Pick<HighlightEstimateInput, 'clipCount' | 'sourceDurationMs' | 'clipMinMs' | 'clipMaxMs'>,
  lead: HighlightModelRate,
  platform: HighlightPlatformRates,
  withRetries: (calls: number) => number,
): HighlightPlatformQuote {
  const minMs = input.clipMinMs ?? HIGHLIGHT_CLIP_MIN_MS_FLOOR;
  const maxMs = input.clipMaxMs ?? HIGHLIGHT_CLIP_MAX_MS_CEILING;
  const text = platform.text ?? lead;
  const clips = highlightClipResearchCount(input.clipCount);
  const sweepRequests = highlightExtraSweepRequests(input.sourceDurationMs);
  return {
    [HighlightPlatformChargeCategory.CLIP_RESEARCH]: call(
      text,
      HIGHLIGHT_RESEARCH_CALL_SIZE,
      clips,
      withRetries(clips),
    ),
    // Low: one try of the shortest clips' lines. High: the longest clips' lines, every call tried twice.
    [HighlightPlatformChargeCategory.CAPTION_CORRECTION]: call(
      text,
      HIGHLIGHT_CORRECTION_CALL_SIZE,
      input.clipCount * highlightCaptionCorrectionBatches(minMs),
      input.clipCount *
        highlightCaptionCorrectionBatches(maxMs) *
        HIGHLIGHT_CAPTION_CORRECTION_CALL_ATTEMPTS,
    ),
    [HighlightPlatformChargeCategory.CLIP_REHEAR]: call(
      platform.speech ?? text,
      HIGHLIGHT_REHEAR_CALL_SIZE,
      input.clipCount * highlightClipRehearCalls(minMs),
      withRetries(input.clipCount * highlightClipRehearCalls(maxMs)),
    ),
    [HighlightPlatformChargeCategory.SWEEP]: call(
      platform.vision ?? lead,
      HIGHLIGHT_SWEEP_CALL_SIZE,
      sweepRequests,
      withRetries(sweepRequests),
    ),
  };
}

/** The estimate's lines: the fewest and the most calls of each step, at its one-call maximum. */
export function highlightPlatformLines(
  input: HighlightEstimateInput,
  lead: HighlightModelRate,
  platform: HighlightPlatformRates,
  withRetries: (calls: number) => number,
): HighlightPlatformLines {
  const quote = highlightPlatformQuote(input, lead, platform, withRetries);
  const line = (step: HighlightPlatformCallQuote): HighlightPlatformLine => ({
    lowMicroUsd: step.perCallMicroUsd * BigInt(step.lowCalls),
    highMicroUsd: step.perCallMicroUsd * BigInt(step.highCalls),
  });
  return {
    research: line(quote[HighlightPlatformChargeCategory.CLIP_RESEARCH]),
    captionCorrection: line(quote[HighlightPlatformChargeCategory.CAPTION_CORRECTION]),
    clipRehear: line(quote[HighlightPlatformChargeCategory.CLIP_REHEAR]),
    sweep: line(quote[HighlightPlatformChargeCategory.SWEEP]),
  };
}

export function sumHighlightPlatformLines(lines: HighlightPlatformLines): HighlightPlatformLine {
  const all = [lines.research, lines.captionCorrection, lines.clipRehear, lines.sweep];
  return {
    lowMicroUsd: all.reduce((total, one) => total + one.lowMicroUsd, 0n),
    highMicroUsd: all.reduce((total, one) => total + one.highMicroUsd, 0n),
  };
}
