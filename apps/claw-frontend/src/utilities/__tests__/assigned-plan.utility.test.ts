import { describe, expect, it } from 'vitest';

import type { BillingPlan, CurrentSubscription } from '@/types/billing.types';
import type { EntitlementPlan } from '@/types/plan.types';
import { resolveAssignedPlan } from '@/utilities/billing.utility';

const granted = { slug: 'pro', name: 'Pro', isTrialExpired: false } as EntitlementPlan;
const free = { slug: 'free', name: 'Free', isTrialExpired: false } as EntitlementPlan;
const plans = [
  { slug: 'free', isDefault: true },
  { slug: 'pro', isDefault: false },
] as BillingPlan[];
const subscription = { planId: 'plan-pro' } as CurrentSubscription;

describe('resolveAssignedPlan', () => {
  // A Pro plan given by an administrator read "Free plan" on Billing.
  it('names a plan the account holds without a subscription', () => {
    expect(resolveAssignedPlan(null, granted, plans)).toBe(granted);
  });

  it('says nothing for the default plan, a subscriber, an ended trial or no plan', () => {
    expect(resolveAssignedPlan(null, free, plans)).toBeNull();
    expect(resolveAssignedPlan(null, free, [])).toBeNull();
    expect(resolveAssignedPlan(subscription, granted, plans)).toBeNull();
    expect(resolveAssignedPlan(null, { ...granted, isTrialExpired: true }, plans)).toBeNull();
    expect(resolveAssignedPlan(null, null, plans)).toBeNull();
  });
});
