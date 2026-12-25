import { describe, expect, it } from 'vitest';

import { isolateBidiAmount } from '@/utilities/bidi-amount.utility';
import { formatMicroUsd as formatDashboardMicroUsd } from '@/utilities/billing-dashboard.utility';
import { formatMinorAmount } from '@/utilities/billing.utility';
import { formatMicroUsd, formatMicroUsdDelta } from '@/utilities/credit.utility';

const LRI = '\u2066';
const PDI = '\u2069';
const MARKS = /[\u200e\u200f\u061c]/u;

/** What the reader reads left to right inside the isolate. */
const isolated = (text: string): string => `${LRI}${text}${PDI}`;
const plainSpaces = (text: string): string => text.replaceAll('\u00a0', ' ');

describe('signed amounts in Arabic and Persian', () => {
  // The credit activity table showed "$-6.0000 US" and "$US 6.0000+".
  it('keeps the sign, the number and a Latin currency symbol in one left-to-right run', () => {
    expect(plainSpaces(formatMicroUsdDelta(-6_000_000, 'ar'))).toBe(isolated('-6.0000 US$'));
    expect(plainSpaces(formatMicroUsdDelta(6_000_000, 'ar'))).toBe(isolated('+6.0000 US$'));
    expect(plainSpaces(formatMicroUsd(-6_000_000, 'ar'))).toBe(isolated('-6.00 US$'));
    expect(plainSpaces(formatMinorAmount(-600, 'USD', 'ar'))).toBe(isolated('-6.00 US$'));
  });

  it('writes a Persian amount without stray direction marks', () => {
    const text = formatMicroUsdDelta(-6_000_000, 'fa');

    expect(text.startsWith(LRI)).toBe(true);
    expect(text.endsWith(PDI)).toBe(true);
    expect(MARKS.test(text)).toBe(false);
  });

  it('isolates only the signed number when the currency is written in Arabic letters', () => {
    const text = formatMinorAmount(-600, 'EGP', 'ar');

    expect(text).toContain(isolated('-6.00'));
    expect(text).toContain('ج.م');
    expect(text.startsWith(isolated('-6.00'))).toBe(true);
  });

  it('keeps a signed Latin amount whole for a caller that passes no locale', () => {
    expect(formatDashboardMicroUsd('-1')).toBe(isolated('-USD 0.000001'));
    expect(formatDashboardMicroUsd('1')).toBe('USD 0.000001');
  });

  it('leaves an unsigned left-to-right amount exactly as it was', () => {
    expect(formatMicroUsd(6_000_000, 'en')).toBe('$6.00');
    expect(formatMinorAmount(600, 'USD', 'de')).not.toContain(LRI);
    expect(isolateBidiAmount('$6.00')).toBe('$6.00');
  });
});
