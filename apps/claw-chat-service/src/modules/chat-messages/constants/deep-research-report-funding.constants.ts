import { DeepResearchReportCallOutcome } from '@claw/shared-types';
import { z } from 'zod';

import {
  ProviderCreditExhaustedException,
  ProviderFunctionToolsRejectedException,
  ProviderModelUnavailableException,
  ProviderOutputLimitException,
  ProviderRateLimitedException,
  ProviderRequestTooLargeException,
  ProviderUnsupportedParameterException,
  ProviderVendorToolRejectedException,
} from '../../../common/errors';

/** What a provider's refusal of a request becomes: it answered nothing and bills nothing. */
export const PROVIDER_REFUSALS = [
  ProviderCreditExhaustedException,
  ProviderFunctionToolsRejectedException,
  ProviderModelUnavailableException,
  ProviderOutputLimitException,
  ProviderRateLimitedException,
  ProviderRequestTooLargeException,
  ProviderUnsupportedParameterException,
  ProviderVendorToolRejectedException,
] as const;

const tokens = z.number().int().min(0);

/** How the paid calls of a job's report ended, as Redis keeps them until they are booked: `[grantId, end]` pairs. */
export const DEEP_RESEARCH_BOOKINGS_SCHEMA = z.array(
  z.tuple([
    z.string().min(1),
    z.object({
      outcome: z.nativeEnum(DeepResearchReportCallOutcome),
      usage: z
        .object({
          inputTokens: tokens,
          cachedInputTokens: tokens,
          cacheWriteInputTokens: tokens,
          outputTokens: tokens,
        })
        .optional(),
    }),
  ]),
);

// invariant(math): prices are per million tokens.
export const TOKENS_PER_PRICE_UNIT = 1_000_000;
// invariant(protocol): the last character of plain Latin text.
export const LAST_ASCII_CODE = 0x7f;
