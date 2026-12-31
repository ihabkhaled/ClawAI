import { DeepResearchEligibilityReason } from '@claw/shared-types';

import { DEEP_RESEARCH_ELIGIBILITY_REASON_BY_REFUSAL } from '../../constants/deep-research-eligibility-reason.constants';
import { DeepResearchStartRefusal } from '../../enums/deep-research-start-policy.enum';

describe('the wire reason for a start refusal', () => {
  const reasons = Object.values(DEEP_RESEARCH_ELIGIBILITY_REASON_BY_REFUSAL);

  it('covers every refusal', () => {
    expect(Object.keys(DEEP_RESEARCH_ELIGIBILITY_REASON_BY_REFUSAL).sort()).toEqual(
      Object.values(DeepResearchStartRefusal).sort(),
    );
  });

  it('never tells two refusals with one word', () => {
    expect(new Set(reasons).size).toBe(reasons.length);
  });

  it.each([
    [DeepResearchStartRefusal.PLAN_NOT_ALLOWED, DeepResearchEligibilityReason.NOT_PAID_PLAN],
    [DeepResearchStartRefusal.BUDGET_NEEDED, DeepResearchEligibilityReason.CONSENT_REQUIRED],
    [DeepResearchStartRefusal.NOT_ENOUGH_CREDIT, DeepResearchEligibilityReason.NO_CREDIT],
  ])('says %s as %s', (refusal, reason) => {
    expect(DEEP_RESEARCH_ELIGIBILITY_REASON_BY_REFUSAL[refusal]).toBe(reason);
  });
});
