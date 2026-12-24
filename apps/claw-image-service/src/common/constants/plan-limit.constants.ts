import { BillingErrorCode } from '@claw/shared-types';

// invariant(wire): auth-service's refusal of a hold once the user's plan reached its monthly money limit. It is not
// "no credit": buying credit or asking another provider cannot lift it, so every chain ends on it.
export const PLAN_LIMIT_FAILURE_CODE: string = BillingErrorCode.PROVIDER_COST_BUDGET_EXCEEDED;

/** Stored beside the code. The same words as the chat's `chat.errors.planUsageLimitReached`. */
export const PLAN_LIMIT_FAILURE_MESSAGE = "You have reached this month's usage limit of your plan.";
