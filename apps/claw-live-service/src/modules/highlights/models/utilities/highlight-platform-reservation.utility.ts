import type { HighlightModelRef } from '@claw/shared-types';
import { geminiThinkingSetting } from '@claw/shared-utilities';

import type { HighlightCallPricingPort } from '../../contracts/ports/highlight-call-pricing.port';
import type { HighlightModelRate } from '../../contracts/types/highlight-pricing.types';
import { HIGHLIGHT_PLATFORM_UNKNOWN_COST_MICRO_USD } from '../constants/highlight-models.constants';
import type { HighlightPlatformDialRequest } from '../types/highlight-models.types';

/**
 * What one platform-paid call counts while it runs: its maximum at the model's published price, or
 * the fixed unknown figure when there is no price. Never zero. The maximum includes the thinking
 * room a model that cannot turn thinking off is sent above `maxOutputTokens`.
 */
export function highlightPlatformReservationMicroUsd(
  pricing: HighlightCallPricingPort,
  rate: HighlightModelRate | null,
  request: Pick<HighlightPlatformDialRequest, 'prompt' | 'images' | 'maxOutputTokens'>,
  model: HighlightModelRef,
): bigint {
  if (!rate?.isPriced) return HIGHLIGHT_PLATFORM_UNKNOWN_COST_MICRO_USD;
  const maximum = pricing.maxCallMicroUsd(rate, {
    // The separator chat puts between the two prompts.
    promptChars: request.prompt.system.length + request.prompt.user.length + 1,
    imageCount: request.images.length,
    maxOutputTokens:
      request.maxOutputTokens +
      geminiThinkingSetting(model.provider, model.model).extraOutputTokens,
  });
  return maximum > 0n ? maximum : HIGHLIGHT_PLATFORM_UNKNOWN_COST_MICRO_USD;
}
