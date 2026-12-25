import { describe, expect, it } from 'vitest';

import { BillingInterval } from '@/enums/billing.enum';
import type { AdminPlanPriceVersion } from '@/types/admin-plan-price.types';
import {
  bpsToPercentText,
  buildPlanShareEconomics,
  percentTextToBps,
} from '@/utilities/plan-share.utility';

const price = (billingInterval: BillingInterval, amountMinor: number): AdminPlanPriceVersion =>
  ({ billingInterval, amountMinor, currency: 'USD', isActive: true }) as AdminPlanPriceVersion;

const STARTER = [price(BillingInterval.MONTHLY, 700), price(BillingInterval.YEARLY, 6720)];

describe('percent and basis points', () => {
  it('converts both ways', () => {
    expect(percentTextToBps('40')).toBe(4000);
    expect(percentTextToBps('12.5')).toBe(1250);
    expect(percentTextToBps('  ')).toBe('');
    expect(bpsToPercentText(4000)).toBe('40');
    expect(bpsToPercentText(1250)).toBe('12.5');
    expect(bpsToPercentText(5)).toBe('0.05');
    expect(bpsToPercentText(null)).toBe('');
  });

  it('refuses text that is not a percentage with at most two decimals', () => {
    for (const text of ['-1', '1.234', 'abc', '1e2']) {
      expect(percentTextToBps(text)).toBeNaN();
    }
  });
});

describe('buildPlanShareEconomics', () => {
  it('gives the owner figures for Starter: $2.80 + $1.40, keeps 40% monthly and 25% yearly', () => {
    const result = buildPlanShareEconomics(STARTER, '40', '20', '', 'en');

    expect(result).toMatchObject({ losesMoney: false });
    expect(result?.credit).toContain('2.80');
    expect(result?.limit).toContain('1.40');
    expect(result?.keepMonthly).toContain('2.80');
    expect(result?.keepYearly).toContain('1.40');
  });

  it('warns when a yearly payment would not cover full use', () => {
    const result = buildPlanShareEconomics(STARTER, '60', '30', '', 'en');

    expect(result?.losesMoney).toBe(true);
  });

  it('uses the fixed ceiling when there is no limit share', () => {
    const result = buildPlanShareEconomics(STARTER, '40', null, '5000000', 'en');

    expect(result?.limit).toContain('5.00');
    expect(result?.losesMoney).toBe(true);
  });

  it('reports no limit, and a loss, when neither a share nor a ceiling bounds the spend', () => {
    const result = buildPlanShareEconomics(STARTER, '40', '', '', 'en');

    expect(result?.limit).toBeNull();
    expect(result?.losesMoney).toBe(true);
  });

  it('shows no yearly figure without a yearly price', () => {
    const result = buildPlanShareEconomics([STARTER[0]!], '40', '20', '', 'en');

    expect(result?.keepYearly).toBeNull();
  });

  it('is silent without a priced monthly version or with an unreadable share', () => {
    expect(buildPlanShareEconomics([], '40', '20', '', 'en')).toBeNull();
    expect(
      buildPlanShareEconomics([price(BillingInterval.MONTHLY, 0)], '40', '20', '', 'en'),
    ).toBeNull();
    expect(buildPlanShareEconomics(STARTER, 'x', '20', '', 'en')).toBeNull();
    expect(buildPlanShareEconomics(STARTER, '40', 'x', '', 'en')).toBeNull();
  });
});
