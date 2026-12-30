import { DeepResearchSettlement } from '@claw/shared-types';
import { z } from 'zod';

import { CREDIT_USER_ID_MAX_LENGTH } from '../../credit/constants/credit.constants';
import { DEEP_RESEARCH_REQUEST_ID_MAX_LENGTH } from '../constants/deep-research-allowance.constants';

const userId = z.string().min(1).max(CREDIT_USER_ID_MAX_LENGTH);
const requestId = z.string().min(1).max(DEEP_RESEARCH_REQUEST_ID_MAX_LENGTH);

// A price rule version (DeepResearchPricePolicyVersion). Any whole number parses: the service answers for the ones
// it does not have, so a caller from a later release gets a coded refusal and not a bad request.
const pricePolicyVersion = z.number().int().positive().max(Number.MAX_SAFE_INTEGER).optional();

export const deepResearchAdmitSchema = z.strictObject({
  userId,
  requestId,
  confirmedPaid: z.boolean(),
  // A bought budget, micro-USD (ADR-311). The range is a registry setting checked in the service, not here.
  budgetMicroUsd: z.number().int().positive().max(Number.MAX_SAFE_INTEGER).optional(),
  // The newest price rule the caller can run. Absent = only the older ones.
  pricePolicyVersion,
});
export type DeepResearchAdmitDto = z.infer<typeof deepResearchAdmitSchema>;

export const deepResearchSettleSchema = z.strictObject({
  userId,
  requestId,
  settlement: z.enum(DeepResearchSettlement),
  // What the job cost the platform, micro-USD; a bought budget gets back what it did not use.
  spentMicroUsd: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).optional(),
  // The price rule the job ran by. A CONSUME of a versioned request without it is refused.
  pricePolicyVersion,
});
export type DeepResearchSettleDto = z.infer<typeof deepResearchSettleSchema>;

export const deepResearchAllowanceParamSchema = z.strictObject({ userId });
export type DeepResearchAllowanceParamDto = z.infer<typeof deepResearchAllowanceParamSchema>;
