import { HighlightAspect, type HighlightPlanPolicy } from '@claw/shared-types';

import type {
  HighlightEstimate,
  HighlightEstimateInput,
} from '../../contracts/types/highlight-charge.types';
import { HIGHLIGHT_ESTIMATE_RETRY_ONE_IN } from '../constants/highlight-estimate.constants';
import { isHighlightPlatformPaidPlan } from '../../contracts/utilities/highlight-platform-paid.utility';
import { highlightPickMaxOutputTokens } from '../../contracts/utilities/highlight-pick-output.utility';
import { highlightShortlistSize } from '../../contracts/utilities/highlight-shortlist.utility';
import { highlightCallTokenBound } from '../../contracts/utilities/highlight-token-estimate.utility';
import { highlightCallMaxMicroUsd } from './highlight-call-cost.utility';
import {
  HIGHLIGHT_CANDIDATES_PER_BATCH,
  HIGHLIGHT_COPY_CALL_MAX_OUTPUT_TOKENS,
  HIGHLIGHT_COPY_CALL_MAX_PROMPT_CHARS,
  HIGHLIGHT_JUDGE_CALL_MAX_IMAGES,
  HIGHLIGHT_JUDGE_CALL_MAX_OUTPUT_TOKENS,
  HIGHLIGHT_JUDGE_CALL_MAX_PROMPT_CHARS,
} from '../../contracts/constants/highlight-model-call.constants';
import type {
  HighlightModelRate,
  HighlightPlatformRates,
} from '../../contracts/types/highlight-pricing.types';
import { HIGHLIGHT_NO_PLATFORM_RATES } from '../constants/highlight-platform-estimate.constants';
import {
  highlightPlatformLines,
  sumHighlightPlatformLines,
} from './highlight-platform-estimate.utility';

/** The plan's own row, else the (disabled) default row. */
export function highlightPlanRow(input: HighlightEstimateInput): HighlightPlanPolicy {
  const { plans, defaultPlan } = input.policy;
  return Object.hasOwn(plans, input.planSlug)
    ? (plans[input.planSlug] ?? defaultPlan)
    : defaultPlan;
}

function judgeBatches(candidates: number): number {
  return Math.ceil(candidates / HIGHLIGHT_CANDIDATES_PER_BATCH);
}

/** The picks' repair rule: one more call in every `HIGHLIGHT_ESTIMATE_RETRY_ONE_IN`. */
export function highlightWithRetries(calls: number): number {
  return calls + Math.ceil(calls / HIGHLIGHT_ESTIMATE_RETRY_ONE_IN);
}

/** The output one call of this pick is held and quoted at, thinking room included. */
function outputOf(
  pick: HighlightEstimateInput['picks'][number] | undefined,
  answerTokens: number,
): number {
  return pick === undefined ? answerTokens : highlightPickMaxOutputTokens(pick, answerTokens);
}

/** What every pick costs to judge `batches` batches. `rates[i]` prices `picks[i]`. */
function judgeCost(
  input: HighlightEstimateInput,
  rates: readonly HighlightModelRate[],
  batches: number,
): bigint {
  return rates.reduce((total, rate, index) => {
    const pick = input.picks.at(index);
    const perCall = highlightCallMaxMicroUsd(rate, {
      promptChars: HIGHLIGHT_JUDGE_CALL_MAX_PROMPT_CHARS,
      imageCount: pick?.supportsVision === true ? HIGHLIGHT_JUDGE_CALL_MAX_IMAGES : 0,
      maxOutputTokens: outputOf(pick, HIGHLIGHT_JUDGE_CALL_MAX_OUTPUT_TOKENS),
    });
    return total + perCall * BigInt(batches);
  }, 0n);
}

/** What pick #1 costs to write `calls` clip texts. */
function copyCost(input: HighlightEstimateInput, rate: HighlightModelRate, calls: number): bigint {
  const perCall = highlightCallMaxMicroUsd(rate, {
    promptChars: HIGHLIGHT_COPY_CALL_MAX_PROMPT_CHARS,
    imageCount: 0,
    maxOutputTokens: outputOf(input.picks[0], HIGHLIGHT_COPY_CALL_MAX_OUTPUT_TOKENS),
  });
  return perCall * BigInt(calls);
}

/**
 * The most daily tokens the picks' calls use: every pick judges every batch and pick #1 writes every
 * clip's text, each call at its largest size, with the same repairs the high price assumes.
 */
function dailyTokens(input: HighlightEstimateInput, shortlist: number): number {
  const batches = highlightWithRetries(judgeBatches(shortlist));
  const judge = input.picks.reduce(
    (total, pick) =>
      total +
      highlightCallTokenBound({
        promptChars: HIGHLIGHT_JUDGE_CALL_MAX_PROMPT_CHARS,
        imageCount: pick.supportsVision ? HIGHLIGHT_JUDGE_CALL_MAX_IMAGES : 0,
        maxOutputTokens: outputOf(pick, HIGHLIGHT_JUDGE_CALL_MAX_OUTPUT_TOKENS),
      }) *
        batches,
    0,
  );
  const copy =
    input.picks.length === 0
      ? 0
      : highlightCallTokenBound({
          promptChars: HIGHLIGHT_COPY_CALL_MAX_PROMPT_CHARS,
          imageCount: 0,
          maxOutputTokens: outputOf(input.picks[0], HIGHLIGHT_COPY_CALL_MAX_OUTPUT_TOKENS),
        }) * highlightWithRetries(input.clipCount);
  return judge + copy;
}

/**
 * What the user may pay for a job: the plan's fixed fees plus the picks' calls (none for a Free
 * job), each at its reserved maximum, which is what an undisclosed cost counts as. Low assumes the fewest calls; high assumes
 * a full shortlist and repairs. `rates` are in the order of `input.picks` (pick #1 first).
 *
 * It also holds the platform-paid calls of the 2026-12-13 quality wave (owner decision: their cost is in
 * the user's estimate): per-clip research, caption correction, a clip heard again and the doubled
 * sweep, from `highlightPlatformLines`, priced at `platform`'s rates (the lead pick's where none).
 */
export function highlightEstimate(
  input: HighlightEstimateInput,
  rates: readonly HighlightModelRate[],
  platform: HighlightPlatformRates = HIGHLIGHT_NO_PLATFORM_RATES,
): HighlightEstimate {
  const plan = highlightPlanRow(input);
  const sourceMinutes = Math.ceil(input.sourceDurationMs / 60_000);
  const renditionCount = input.clipCount * (input.aspect === HighlightAspect.BOTH ? 2 : 1);
  const fixed =
    BigInt(sourceMinutes) * BigInt(plan.priceMicroUsdPerSourceMinute) +
    BigInt(renditionCount) * BigInt(plan.priceMicroUsdPerRendition);
  // The same rule CANDIDATES keeps its shortlist by: one function, so the two cannot drift.
  const shortlist = highlightShortlistSize(input.clipCount, input.policy);
  // A Free job's picks are ClawAI's to pay (owner 2026-11-30): the user is asked for none of it.
  const billed = isHighlightPlatformPaidPlan(input.planSlug) ? [] : rates;
  const lead = billed[0];
  const lowCopy = lead === undefined ? 0n : copyCost(input, lead, input.clipCount);
  const highCopy =
    lead === undefined ? 0n : copyCost(input, lead, highlightWithRetries(input.clipCount));
  const extra =
    lead === undefined
      ? { lowMicroUsd: 0n, highMicroUsd: 0n }
      : sumHighlightPlatformLines(
          highlightPlatformLines(input, lead, platform, highlightWithRetries),
        );
  return {
    lowMicroUsd:
      fixed + judgeCost(input, billed, judgeBatches(input.clipCount)) + lowCopy + extra.lowMicroUsd,
    highMicroUsd:
      fixed +
      judgeCost(input, billed, highlightWithRetries(judgeBatches(shortlist))) +
      highCopy +
      extra.highMicroUsd,
    sourceMinutes,
    renditionCount,
    dailyTokens: dailyTokens(input, shortlist),
  };
}
