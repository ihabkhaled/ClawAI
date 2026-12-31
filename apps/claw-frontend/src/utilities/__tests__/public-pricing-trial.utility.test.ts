import { describe, expect, it } from 'vitest';

import type { PublicPlan } from '@/types/public-pricing.types';
import { selectTrialDays } from '@/utilities/public-pricing-trial.utility';

const plan = (isTrial: boolean, trialDurationDays: number | null): PublicPlan =>
  ({ isTrial, trialDurationDays }) as PublicPlan;

describe('selectTrialDays', () => {
  it('takes the length of the trial plan', () => {
    expect(selectTrialDays([plan(false, null), plan(true, 45)])).toBe(45);
  });

  it.each([
    ['an unreadable catalog', null],
    ['no trial plan', [plan(false, null)]],
    ['a trial plan with no length', [plan(true, null)]],
  ])('is null for %s', (_name, plans) => {
    expect(selectTrialDays(plans)).toBeNull();
  });
});
