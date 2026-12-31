import { DeepResearchAdmissionReason, DeepResearchEligibilityReason } from '@claw/shared-types';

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
  [DeepResearchStartRefusal.OPTIONS_CHANGED]: DeepResearchEligibilityReason.OPTIONS_CHANGED,
  [DeepResearchStartRefusal.DAILY_CHARGE_LIMIT]: DeepResearchEligibilityReason.DAILY_SPEND_LIMIT,
  [DeepResearchStartRefusal.NOT_ENOUGH_CREDIT]: DeepResearchEligibilityReason.NO_CREDIT,
};

/** The older word beside it: every caller already reads these, so an unknown refusal can never look like a yes. */
export const DEEP_RESEARCH_ADMISSION_REASON_BY_REFUSAL: Readonly<
  Record<DeepResearchStartRefusal, DeepResearchAdmissionReason | null>
> = {
  [DeepResearchStartRefusal.ACCOUNT_NOT_ACTIVE]: DeepResearchAdmissionReason.PLAN_UNREADABLE,
  [DeepResearchStartRefusal.EMAIL_NOT_VERIFIED]: DeepResearchAdmissionReason.EMAIL_NOT_VERIFIED,
  [DeepResearchStartRefusal.PLAN_UNREADABLE]: DeepResearchAdmissionReason.PLAN_UNREADABLE,
  [DeepResearchStartRefusal.PLAN_NOT_ALLOWED]: DeepResearchAdmissionReason.PLAN_OFF,
  [DeepResearchStartRefusal.PRICE_POLICY_NOT_SET]: DeepResearchAdmissionReason.PLAN_UNREADABLE,
  // Not a refusal for the caller: it asks the user for a limit.
  [DeepResearchStartRefusal.BUDGET_NEEDED]: null,
  [DeepResearchStartRefusal.BUDGET_OUT_OF_RANGE]: DeepResearchAdmissionReason.BUDGET_OUT_OF_RANGE,
  [DeepResearchStartRefusal.OPTIONS_CHANGED]: DeepResearchAdmissionReason.BUDGET_OUT_OF_RANGE,
  [DeepResearchStartRefusal.DAILY_CHARGE_LIMIT]: DeepResearchAdmissionReason.NO_CREDIT_OR_LIMIT,
  [DeepResearchStartRefusal.NOT_ENOUGH_CREDIT]: DeepResearchAdmissionReason.NO_CREDIT_OR_LIMIT,
};
