import {
  DeepResearchPriceLineKey,
  DeepResearchSettleCause,
  DeepResearchSettlement,
} from '@claw/shared-types';
import { z } from 'zod';

import { CREDIT_USER_ID_MAX_LENGTH } from '../../credit/constants/credit.constants';
import {
  DEEP_RESEARCH_PAUSE_ID_MAX_LENGTH,
  DEEP_RESEARCH_REQUEST_ID_MAX_LENGTH,
} from '../constants/deep-research-allowance.constants';
import { DEEP_RESEARCH_MAX_OPTION_LINES } from '../constants/deep-research-price-policy.constants';

const userId = z.string().min(1).max(CREDIT_USER_ID_MAX_LENGTH);
const requestId = z.string().min(1).max(DEEP_RESEARCH_REQUEST_ID_MAX_LENGTH);

// A price rule version (DeepResearchPricePolicyVersion). Any whole number parses: the service answers for the ones
// it does not have, so a caller from a later release gets a coded refusal and not a bad request.
const pricePolicyVersion = z.number().int().positive().max(Number.MAX_SAFE_INTEGER).optional();

const wholeAmount = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);
// invariant(protocol): the size of the stored column.
const units = z.number().int().min(0).max(2_147_483_647);

const options = z
  .array(
    z.strictObject({
      key: z.enum(DeepResearchPriceLineKey),
      priceMicroUsd: wholeAmount,
      plannedUnits: units,
    }),
  )
  .max(DEEP_RESEARCH_MAX_OPTION_LINES);

// What each part of a job did: facts only, never an amount to charge.
const lineFacts = z
  .array(
    z.strictObject({
      key: z.enum(DeepResearchPriceLineKey),
      usedCostMicroUsd: wholeAmount,
      ran: z.boolean(),
      countedUnits: units,
      doneUnits: units,
    }),
  )
  .min(1)
  .max(DEEP_RESEARCH_MAX_OPTION_LINES + 1);

export const deepResearchAdmitSchema = z.strictObject({
  userId,
  requestId,
  confirmedPaid: z.boolean(),
  // A bought budget, micro-USD (ADR-311). The range is a registry setting checked in the service, not here.
  budgetMicroUsd: z.number().int().positive().max(Number.MAX_SAFE_INTEGER).optional(),
  // The newest price rule the caller can run. Absent = only the older ones.
  pricePolicyVersion,
  // The options the user added, inside the budget. Read only under the newer rule.
  options: options.optional(),
  // The second whole budget the job may go on to by itself. Read only under the newer rule.
  secondLimitMicroUsd: z.number().int().positive().max(Number.MAX_SAFE_INTEGER).optional(),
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
  // Why the job ended and what each part used. A CONSUME of a wallet request without both is refused.
  cause: z.enum(DeepResearchSettleCause).optional(),
  lines: lineFacts.optional(),
  cancelledAt: z.iso.datetime().optional(),
});
export type DeepResearchSettleDto = z.infer<typeof deepResearchSettleSchema>;

export const deepResearchQuoteSchema = z.strictObject({
  userId,
  // The newest price rule the caller can run.
  pricePolicyVersion: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
});
export type DeepResearchQuoteDto = z.infer<typeof deepResearchQuoteSchema>;

export const deepResearchMoneySchema = z.strictObject({
  userId,
  requestId,
  pricePolicyVersion: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
  // Held for calls in flight and set aside for the report, as cost.
  heldCostMicroUsd: wholeAmount,
  lines: lineFacts,
});
export type DeepResearchMoneyDto = z.infer<typeof deepResearchMoneySchema>;

export const deepResearchExtendSchema = z.strictObject({
  userId,
  requestId,
  pauseId: z.string().min(1).max(DEEP_RESEARCH_PAUSE_ID_MAX_LENGTH),
  approvalKey: z.string().min(1).max(DEEP_RESEARCH_REQUEST_ID_MAX_LENGTH),
  addMicroUsd: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
  // The whole budget after this top-up, as the person approved it.
  expectedTotalMicroUsd: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
});
export type DeepResearchExtendDto = z.infer<typeof deepResearchExtendSchema>;

export const deepResearchAllowanceParamSchema = z.strictObject({ userId });
export type DeepResearchAllowanceParamDto = z.infer<typeof deepResearchAllowanceParamSchema>;
