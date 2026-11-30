import type { ModelCostRates } from '@claw/shared-types';

import { LONG_CONTEXT_HOLD_MARGIN_PERCENT } from './long-context.constants';

/** The tier's version of a base rate: never below the base, and the base when the tier names none. */
function tierRate(base: number | null, tier: number | null | undefined): number | null {
  if (tier === null || tier === undefined) {
    return base;
  }
  return base === null ? tier : Math.max(base, tier);
}

/**
 * A secondary rate (cache write, audio, reasoning) inside the tier. The cards publish no separate
 * tier figure for most of them, so it moves by the same step as the rate it belongs to (Anthropic's
 * cache write stays 1.25 times input) and is never below the tier rate itself. Null stays null: the
 * calculator then falls back to the tier rate.
 */
function scaledRate(
  rate: number | null | undefined,
  base: number | null,
  tier: number | null,
): number | null {
  if (rate === null || rate === undefined) {
    return null;
  }
  if (tier === null) {
    return rate;
  }
  const scaled = base === null || base <= 0 ? rate : Math.ceil((rate * tier) / base);
  return Math.max(rate, scaled, tier);
}

function tierRates(rates: ModelCostRates): ModelCostRates {
  const input = tierRate(rates.inputPerMillionMicroUsd, rates.longContextInputPerMillionMicroUsd);
  const output = tierRate(
    rates.outputPerMillionMicroUsd,
    rates.longContextOutputPerMillionMicroUsd,
  );
  const baseCached = rates.cachedInputPerMillionMicroUsd ?? rates.inputPerMillionMicroUsd;
  // No tier cache price published: charge the full tier input rate, never a guess below it.
  const cached = tierRate(baseCached, rates.longContextCachedInputPerMillionMicroUsd ?? input);
  const write = rates.cacheWritePerMillionMicroUsd;
  return {
    ...rates,
    inputPerMillionMicroUsd: input,
    outputPerMillionMicroUsd: output,
    cachedInputPerMillionMicroUsd: cached,
    cacheWritePerMillionMicroUsd:
      write === null || write <= 0 ? null : scaledRate(write, rates.inputPerMillionMicroUsd, input),
    audioInputPerMillionMicroUsd: scaledRate(
      rates.audioInputPerMillionMicroUsd,
      rates.inputPerMillionMicroUsd,
      input,
    ),
    cachedAudioInputPerMillionMicroUsd: scaledRate(
      rates.cachedAudioInputPerMillionMicroUsd,
      baseCached,
      cached,
    ),
    reasoningPerMillionMicroUsd: scaledRate(
      rates.reasoningPerMillionMicroUsd,
      rates.outputPerMillionMicroUsd,
      output,
    ),
    // Resolved: applying the rates again must not step them up twice.
    longContextThresholdTokens: null,
  };
}

function thresholdOf(rates: ModelCostRates): number | null {
  const threshold = rates.longContextThresholdTokens;
  return threshold === null || threshold === undefined || threshold <= 0 ? null : threshold;
}

/**
 * The rates one request is SETTLED at, from the prompt size the provider reported. `promptTokens` is
 * the whole prompt: fresh, cached, cache-written and audio tokens together. Over the threshold, the
 * whole request (output included) is billed at the tier.
 */
export function ratesForPromptTokens(rates: ModelCostRates, promptTokens: number): ModelCostRates {
  const threshold = thresholdOf(rates);
  return threshold === null || promptTokens <= threshold ? rates : tierRates(rates);
}

/**
 * The rates a HOLD is sized at. The prompt count before a call is an estimate and settlement is
 * capped at the hold, so the tier applies a margin early
 * ({@link LONG_CONTEXT_HOLD_MARGIN_PERCENT}). Never cheaper than
 * {@link ratesForPromptTokens} for the same count; the unused part of a hold is given back.
 */
export function ratesForHeldPrompt(rates: ModelCostRates, promptTokens: number): ModelCostRates {
  const threshold = thresholdOf(rates);
  if (threshold === null) {
    return rates;
  }
  const holdFrom = Math.floor((threshold * (100 - LONG_CONTEXT_HOLD_MARGIN_PERCENT)) / 100);
  return promptTokens <= holdFrom ? rates : tierRates(rates);
}
