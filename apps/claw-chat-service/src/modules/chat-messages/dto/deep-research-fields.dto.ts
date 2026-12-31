import {
  DeepResearchDateScope,
  DeepResearchLanguageScope,
  DeepResearchPriceLineKey,
} from '@claw/shared-types';
import { z } from 'zod';

import { DEEP_RESEARCH_FOCUS_MAX_CHARS } from '../constants/deep-research.constants';

/**
 * What a send that picked Deep research carries beyond `researchMode` (ADR-307). Spread by EVERY chat DTO next to
 * `researchFields`, so the box before a paid job reaches every surface the same way (rule 59; the parity spec fails
 * when one is missed). Normal chat's `createMessageSchema` declares the same three fields itself.
 */
/**
 * The answer to the privacy warning (ADR-352). Only its shape is checked here: research-service compares the
 * revision with the exact text it is about to send out.
 */
export const disclosureConsentField = z
  .strictObject({
    revision: z.string().regex(/^[\da-f]{64}$/u),
    locale: z.string().min(2).max(35),
  })
  .optional();

/**
 * The options a person added to their budget, as quoted. Only the shape is checked here: auth-service refuses a
 * line that is not offered at this price.
 */
export const deepResearchOptionsField = z
  .array(
    z.strictObject({
      key: z.enum(DeepResearchPriceLineKey).exclude([DeepResearchPriceLineKey.BASE]),
      priceMicroUsd: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
      plannedUnits: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
    }),
  )
  .max(Object.keys(DeepResearchPriceLineKey).length)
  .optional();

/**
 * Which languages are searched and which publication dates (the start card's Advanced choices). Only the shape is
 * checked here: research-service judges that chosen languages and custom dates are complete. Normal chat spreads
 * this too.
 */
export const deepResearchScopeFields = {
  languageScope: z.enum(DeepResearchLanguageScope).optional(),
  researchLanguages: z.array(z.string().min(2).max(35)).min(1).max(100).optional(),
  dateScope: z.enum(DeepResearchDateScope).optional(),
  dateFrom: z.iso.date().optional(),
  dateTo: z.iso.date().optional(),
};

export const deepResearchFields = {
  ...deepResearchScopeFields,
  deepResearchOptions: deepResearchOptionsField,
  // The user saw the price of one Deep research job above their monthly count and agreed.
  confirmedPaid: z.boolean().optional(),
  // Believed only together with confirmedPaid, and only when it equals the price research-service served.
  confirmedPriceMicroUsd: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).optional(),
  // Buy this one job with a budget (micro-USD) instead of the monthly count (ADR-311). Only the shape is checked here:
  // the range is an auth-service registry setting, checked where the money is held, and the whole budget is held.
  budgetMicroUsd: z.number().int().positive().max(Number.MAX_SAFE_INTEGER).optional(),
  // A UUID the page makes once per press of Send: a network retry carries the same one and gets the same job.
  clientRequestId: z.string().uuid().optional(),
  // The smaller report the user chose when the full one did not fit their allowance (N1).
  smallerReport: z.boolean().optional(),
  // The optional focus box: what the study should concentrate on.
  focus: z.string().trim().min(1).max(DEEP_RESEARCH_FOCUS_MAX_CHARS).optional(),
  disclosureConsent: disclosureConsentField,
};
