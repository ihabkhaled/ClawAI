import { DeepResearchEligibilityReason } from '@claw/shared-types';

import { DeepResearchStartRefusal } from '../enums/deep-research-start-policy.enum';

/** The wire word for each refusal of the start policy. The record type makes a new refusal fail the build. */
export const DEEP_RESEARCH_ELIGIBILITY_REASON_BY_REFUSAL: Readonly<
  Record<DeepResearchStartRefusal, DeepResearchEligibilityReason>
> = {
  [DeepResearchStartRefusal.ACCOUNT_NOT_ACTIVE]: DeepResearchEligibilityReason.ACCOUNT_NOT_ACTIVE,
  [DeepResearchStartRefusal.EMAIL_NOT_VERIFIED]: DeepResearchEligibilityReason.EMAIL_NOT_VERIFIED,
  [DeepResearchStartRefusal.PLAN_UNREADABLE]: DeepResearchEligibilityReason.PLAN_UNREADABLE,
  [DeepResearchStartRefusal.PLAN_NOT_ALLOWED]: DeepResearchEligibilityReason.NOT_PAID_PLAN,
  [DeepResearchStartRefusal.PRICE_POLICY_NOT_SET]:
    DeepResearchEligibilityReason.PRICING_UNAVAILABLE,
  [DeepResearchStartRefusal.BUDGET_NEEDED]: DeepResearchEligibilityReason.CONSENT_REQUIRED,
  [DeepResearchStartRefusal.BUDGET_OUT_OF_RANGE]: DeepResearchEligibilityReason.LIMIT_OUT_OF_RANGE,
  [DeepResearchStartRefusal.DAILY_CHARGE_LIMIT]: DeepResearchEligibilityReason.DAILY_SPEND_LIMIT,
  [DeepResearchStartRefusal.NOT_ENOUGH_CREDIT]: DeepResearchEligibilityReason.NO_CREDIT,
};
