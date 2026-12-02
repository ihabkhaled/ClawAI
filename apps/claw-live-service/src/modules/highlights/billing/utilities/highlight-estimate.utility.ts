import { HighlightAspect, type HighlightPlanPolicy } from '@claw/shared-types';

import type {
  HighlightEstimate,
  HighlightEstimateInput,
} from '../../contracts/types/highlight-charge.types';
import { HIGHLIGHT_ESTIMATE_RETRY_ONE_IN } from '../constants/highlight-estimate.constants';
import { isHighlightPlatformPaidPlan } from '../../contracts/utilities/highlight-platform-paid.utility';
import { highlightCallTokenBound } from '../../contracts/utilities/highlight-token-estimate.utility';
import { highlightCallMaxMicroUsd } from './highlight-call-cost.utility';
import {
  HIGHLIGHT_CANDIDATES_PER_BATCH,
  HIGHLIGHT_CANDIDATES_PER_CLIP,
  HIGHLIGHT_COPY_CALL_MAX_OUTPUT_TOKENS,
  HIGHLIGHT_COPY_CALL_MAX_PROMPT_CHARS,
  HIGHLIGHT_JUDGE_CALL_MAX_IMAGES,
  HIGHLIGHT_JUDGE_CALL_MAX_OUTPUT_TOKENS,
  HIGHLIGHT_JUDGE_CALL_MAX_PROMPT_CHARS,
  HIGHLIGHT_MAX_CANDIDATES,
} from '../../contracts/constants/highlight-model-call.constants';
import type { HighlightModelRate } from '../../contracts/types/highlight-pricing.types';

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

function withRetries(calls: number): number {
  return calls + Math.ceil(calls / HIGHLIGHT_ESTIMATE_RETRY_ONE_IN);
}

/** What every pick costs to judge `batches` batches. `rates[i]` prices `picks[i]`. */
function judgeCost(
  input: HighlightEstimateInput,
  rates: readonly HighlightModelRate[],
  batches: number,
): bigint {
  return rates.reduce((total, rate, index) => {
    const perCall = highlightCallMaxMicroUsd(rate, {
      promptChars: HIGHLIGHT_JUDGE_CALL_MAX_PROMPT_CHARS,
      imageCount:
        input.picks.at(index)?.supportsVision === true ? HIGHLIGHT_JUDGE_CALL_MAX_IMAGES : 0,
      maxOutputTokens: HIGHLIGHT_JUDGE_CALL_MAX_OUTPUT_TOKENS,
    });
    return total + perCall * BigInt(batches);
  }, 0n);
}

/** What pick #1 costs to write `calls` clip texts. */
function copyCost(rate: HighlightModelRate, calls: number): bigint {
  const perCall = highlightCallMaxMicroUsd(rate, {
    promptChars: HIGHLIGHT_COPY_CALL_MAX_PROMPT_CHARS,
    imageCount: 0,
    maxOutputTokens: HIGHLIGHT_COPY_CALL_MAX_OUTPUT_TOKENS,
  });
  return perCall * BigInt(calls);
}

/**
 * The most daily tokens the picks' calls use: every pick judges every batch and pick #1 writes every
 * clip's text, each call at its largest size, with the same repairs the high price assumes.
 */
function dailyTokens(input: HighlightEstimateInput, shortlist: number): number {
  const batches = withRetries(judgeBatches(shortlist));
  const judge = input.picks.reduce(
    (total, pick) =>
      total +
      highlightCallTokenBound({
        promptChars: HIGHLIGHT_JUDGE_CALL_MAX_PROMPT_CHARS,
        imageCount: pick.supportsVision ? HIGHLIGHT_JUDGE_CALL_MAX_IMAGES : 0,
        maxOutputTokens: HIGHLIGHT_JUDGE_CALL_MAX_OUTPUT_TOKENS,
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
          maxOutputTokens: HIGHLIGHT_COPY_CALL_MAX_OUTPUT_TOKENS,
        }) * withRetries(input.clipCount);
  return judge + copy;
}

/**
 * What the user may pay for a job: the plan's fixed fees plus the picks' calls (none for a Free
 * job), each at its reserved maximum, which is what an undisclosed cost counts as. Low assumes the fewest calls; high assumes
 * a full shortlist and repairs. `rates` are in the order of `input.picks` (pick #1 first).
 */
export function highlightEstimate(
  input: HighlightEstimateInput,
  rates: readonly HighlightModelRate[],
): HighlightEstimate {
  const plan = highlightPlanRow(input);
  const sourceMinutes = Math.ceil(input.sourceDurationMs / 60_000);
  const renditionCount = input.clipCount * (input.aspect === HighlightAspect.BOTH ? 2 : 1);
  const fixed =
    BigInt(sourceMinutes) * BigInt(plan.priceMicroUsdPerSourceMinute) +
    BigInt(renditionCount) * BigInt(plan.priceMicroUsdPerRendition);
  const shortlist = Math.max(
    input.clipCount,
    Math.min(input.clipCount * HIGHLIGHT_CANDIDATES_PER_CLIP, HIGHLIGHT_MAX_CANDIDATES),
  );
  // A Free job's picks are ClawAI's to pay (owner 2026-11-30): the user is asked for none of it.
  const billed = isHighlightPlatformPaidPlan(input.planSlug) ? [] : rates;
  const lead = billed[0];
  const lowCopy = lead === undefined ? 0n : copyCost(lead, input.clipCount);
  const highCopy = lead === undefined ? 0n : copyCost(lead, withRetries(input.clipCount));
  return {
    lowMicroUsd: fixed + judgeCost(input, billed, judgeBatches(input.clipCount)) + lowCopy,
    highMicroUsd: fixed + judgeCost(input, billed, withRetries(judgeBatches(shortlist))) + highCopy,
    sourceMinutes,
    renditionCount,
    dailyTokens: dailyTokens(input, shortlist),
  };
}
