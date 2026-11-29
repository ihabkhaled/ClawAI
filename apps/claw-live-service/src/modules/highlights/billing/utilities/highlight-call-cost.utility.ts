import { TOKENS_PER_PRICING_UNIT } from '@claw/shared-constants';
import { estimateInputCostMicroUsd } from '@claw/shared-utilities';

import {
  HIGHLIGHT_CHARS_PER_PROMPT_TOKEN,
  HIGHLIGHT_IMAGE_PROMPT_TOKENS,
} from '../constants/highlight-pricing.constants';
import type {
  HighlightCallSize,
  HighlightModelRate,
} from '../../contracts/types/highlight-pricing.types';

export function highlightPromptTokenBound(promptChars: number, imageCount: number): number {
  return (
    Math.ceil(promptChars / HIGHLIGHT_CHARS_PER_PROMPT_TOKEN) +
    imageCount * HIGHLIGHT_IMAGE_PROMPT_TOKENS
  );
}

/**
 * The most one call can cost: the prompt at the input rate (images counted as tokens) and every
 * allowed output token at the dearer of the output and reasoning rates, as auth sizes its hold. The
 * spend check and the estimate both use this one function.
 */
export function highlightCallMaxMicroUsd(
  rate: HighlightModelRate,
  size: HighlightCallSize,
): bigint {
  const input = estimateInputCostMicroUsd(
    highlightPromptTokenBound(size.promptChars, size.imageCount),
    0,
    rate.rates,
  );
  const outputRate = Math.max(
    rate.rates.outputPerMillionMicroUsd ?? 0,
    rate.rates.reasoningPerMillionMicroUsd ?? 0,
  );
  const unit = BigInt(TOKENS_PER_PRICING_UNIT);
  const output = (BigInt(size.maxOutputTokens) * BigInt(outputRate) + unit - 1n) / unit;
  return BigInt(input) + output;
}
