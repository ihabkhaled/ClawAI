import type {
  DeepResearchReportCallUsage,
  DeepResearchReportModelRate,
  ModelCostRates,
} from '@claw/shared-types';
import { calculateCostMicroUsd, ratesForHeldPrompt } from '@claw/shared-utilities';

import type { DeepJobOptionTerms } from '../types/deep-job-option.types';
import type { DeepReportCallSize } from '../types/deep-report-funding.types';
import { hasNewerPricePolicy } from './deep-price-policy.utility';

const PER_MILLION = 1_000_000;
const PERCENT = 100;

/** Hidden thinking is counted as output, so output is priced at the dearer of the two. */
const outputRateOf = (rates: ModelCostRates): number =>
  Math.max(rates.outputPerMillionMicroUsd ?? 0, rates.reasoningPerMillionMicroUsd ?? 0);

const costOf = (
  rates: ModelCostRates,
  inputTokens: number,
  outputTokens: number,
  cached: { read: number; written: number } = { read: 0, written: 0 },
): number =>
  calculateCostMicroUsd(
    {
      inputTokens,
      cachedInputTokens: cached.read,
      cacheWriteInputTokens: cached.written,
      reasoningTokens: 0,
      outputTokens,
      toolCalls: 0,
      searchCalls: 0,
      imageUnits: 0,
    },
    { ...rates, outputPerMillionMicroUsd: outputRateOf(rates) },
  );

/**
 * What of a job's cap is kept for its report: a share of the job's own part, the options' money not counted. Nothing
 * under the older rules, where the person's AI allowance pays for the report, or for a job without a cap.
 */
export function reportReserveOf(
  pricePolicyVersion: number | null,
  maxCostMicroUsd: number | null,
  optionCaps: readonly DeepJobOptionTerms[],
  percent: number,
): number {
  if (!hasNewerPricePolicy(pricePolicyVersion) || maxCostMicroUsd === null) {
    return 0;
  }
  const options = optionCaps.reduce((sum, option) => sum + option.maxCostMicroUsd, 0);
  return Math.floor((Math.max(0, maxCostMicroUsd - options) * percent) / PERCENT);
}

/** The dearest a model can bill, its long-prompt price included. */
export function highestRatesOf(
  rates: ModelCostRates,
): Pick<DeepResearchReportModelRate, 'inputPerMillionMicroUsd' | 'outputPerMillionMicroUsd'> {
  return {
    inputPerMillionMicroUsd: Math.max(
      rates.inputPerMillionMicroUsd ?? 0,
      rates.cacheWritePerMillionMicroUsd ?? 0,
      rates.longContextInputPerMillionMicroUsd ?? 0,
    ),
    outputPerMillionMicroUsd: Math.max(
      outputRateOf(rates),
      rates.longContextOutputPerMillionMicroUsd ?? 0,
    ),
  };
}

/** The longest answer the money left covers, up to what was asked for; null when that is under the least useful one. */
export function callSizeOf(
  rates: ModelCostRates,
  asked: { promptTokens: number; maxOutputTokens: number; minOutputTokens: number },
  leftMicroUsd: number | null,
): DeepReportCallSize | null {
  const held = ratesForHeldPrompt(rates, asked.promptTokens);
  const { promptTokens } = asked;
  const full = costOf(held, promptTokens, asked.maxOutputTokens);
  if (leftMicroUsd === null || full <= leftMicroUsd) {
    return { maxOutputTokens: asked.maxOutputTokens, maxMicroUsd: full };
  }
  const forOutput = leftMicroUsd - costOf(held, promptTokens, 0);
  const rate = outputRateOf(held);
  const maxOutputTokens = rate === 0 ? 0 : Math.floor((forOutput * PER_MILLION) / rate);
  return maxOutputTokens < Math.min(asked.minOutputTokens, asked.maxOutputTokens)
    ? null
    : { maxOutputTokens, maxMicroUsd: costOf(held, promptTokens, maxOutputTokens) };
}

/** What a call cost, at the prices it was granted at. */
export function callCostOf(rates: ModelCostRates, usage: DeepResearchReportCallUsage): number {
  return costOf(rates, usage.inputTokens, usage.outputTokens, {
    read: usage.cachedInputTokens,
    written: usage.cacheWriteInputTokens,
  });
}
