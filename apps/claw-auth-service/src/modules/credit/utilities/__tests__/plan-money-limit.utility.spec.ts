import { describe, expect, it } from 'vitest';

import { planMoneyLimitMicroUsd } from '../plan-money-limit.utility';

type Plan = NonNullable<Parameters<typeof planMoneyLimitMicroUsd>[0]>;

function plan(pin: Record<string, unknown> | null): Plan {
  return {
    id: 'plan-1',
    monthlyProviderCostCeilingMicroUsd: 500n,
    pinnedPrice: pin === null ? null : ({ planId: 'plan-1', ...pin } as Plan['pinnedPrice']),
  };
}

describe('planMoneyLimitMicroUsd', () => {
  it('is the share of the monthly price on the version', () => {
    expect(planMoneyLimitMicroUsd(plan({ costLimitPercentBps: 2000, monthlyBaseMinor: 700 }))).toBe(
      1_400_000n,
    );
  });

  it('is zero for a share of zero', () => {
    expect(planMoneyLimitMicroUsd(plan({ costLimitPercentBps: 0, monthlyBaseMinor: 700 }))).toBe(
      0n,
    );
  });

  it.each<[string, Plan | null, bigint | null]>([
    ['no version', plan(null), 500n],
    ['a version without a share', plan({ costLimitPercentBps: null, monthlyBaseMinor: 700 }), 500n],
    ['a plan with no price', plan({ costLimitPercentBps: 2000, monthlyBaseMinor: 0 }), 500n],
    ['no plan', null, null],
  ])('falls back to the fixed column for %s', (_name, input, expected) => {
    expect(planMoneyLimitMicroUsd(input)).toBe(expected);
  });
});
