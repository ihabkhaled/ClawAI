import { z } from 'zod';

import { MICRO_USD_TEXT_PATTERN } from '@/constants/plan-share.constants';
import { PAYG_CREDIT_PERCENT_BPS_MAX } from '@/constants/plan.constants';

// The price-version fields auth-service sends beside a plan and a user (names agreed 2026-12-25).

const microUsdText = z.string().regex(MICRO_USD_TEXT_PATTERN);

export const planTermsSchema = z
  .object({ priceVersion: z.number().int().min(1), monthlyCreditMicroUsd: microUsdText })
  .nullable();

export const adminUserPlanTermsSchema = z
  .object({
    priceVersion: z.number().int().min(1),
    monthlyCreditMicroUsd: microUsdText,
    monthlyCostLimitMicroUsd: microUsdText.nullable(),
  })
  .nullable();

export const costLimitPercentBpsSchema = z
  .number()
  .int()
  .min(0)
  .max(PAYG_CREDIT_PERCENT_BPS_MAX)
  .nullable();
