import { describe, expect, it } from 'vitest';

import { formatBasisPoints, formatMicroUsd } from '@/utilities/billing-dashboard.utility';

describe('billing dashboard formatting', () => {
  it('formats micro USD exactly without converting through a float', () => {
    expect(formatMicroUsd('12345678', 'en')).toBe('$12.345678');
    expect(formatMicroUsd('500000', 'en')).toBe('$0.50');
    expect(formatMicroUsd('-1', 'en')).toBe('\u2066-$0.000001\u2069');
    expect(formatMicroUsd('9007199254740993000001', 'en')).toBe('$9,007,199,254,740,993.000001');
  });

  it('writes money the way the app language does', () => {
    expect(formatMicroUsd('1234567', 'de')).toBe('1,234567\u00a0$');
  });

  it('formats integer basis points as a percentage', () => {
    expect(formatBasisPoints(1_234)).toBe('12.34%');
  });
});
