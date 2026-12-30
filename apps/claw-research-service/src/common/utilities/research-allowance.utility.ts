import { HttpStatus } from '@nestjs/common';
import { BillingErrorCode } from '@claw/shared-types';

import {
  RESEARCH_ALLOWANCE_REFUSAL_MESSAGES,
  RESEARCH_PLAN_REFUSAL_MESSAGE_KEY,
  TRIAL_REFUSAL_MESSAGES,
} from '../constants/research-usage.constants';
import { ResearchErrorCode } from '../enums/research-error-code.enum';
import { BusinessException } from '../errors/business.exception';
import type {
  ResearchAllowanceRefusal,
  ReservedResearchFeature,
} from '../types/research-usage.types';

const MONEY_REFUSAL_CODES: ReadonlySet<string> = new Set([
  BillingErrorCode.PROVIDER_COST_BUDGET_EXCEEDED,
  BillingErrorCode.PAYG_CREDIT_EXHAUSTED,
]);

/** The refusal a caller sees: the plan code the web already shows, with the numbers behind it. */
export function researchAllowanceRefusal(
  feature: ReservedResearchFeature,
  refusal: ResearchAllowanceRefusal,
): BusinessException {
  return new BusinessException(
    RESEARCH_PLAN_REFUSAL_MESSAGE_KEY,
    ResearchErrorCode.PLAN_FEATURE_DISABLED,
    HttpStatus.FORBIDDEN,
    {
      feature,
      reason: refusal.reason,
      used: refusal.used,
      limit: refusal.limit,
      window: refusal.window,
      message: RESEARCH_ALLOWANCE_REFUSAL_MESSAGES.get(feature),
    },
  );
}

/** True for a plan or money refusal: the user's allowance or the job's cap, never a provider's fault. */
export function isAllowanceRefusal(error: unknown): error is BusinessException {
  return (
    error instanceof BusinessException &&
    (error.code === ResearchErrorCode.PLAN_FEATURE_DISABLED ||
      error.code === ResearchErrorCode.JOB_MONEY_REFUSED ||
      TRIAL_REFUSAL_MESSAGES.has(error.code) ||
      MONEY_REFUSAL_CODES.has(error.code))
  );
}
