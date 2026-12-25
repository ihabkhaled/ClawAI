import type { LocalizedMoneyView } from '@claw/shared-types';
import { describe, expect, it } from 'vitest';

import { formatQuotaLimit } from '@/utilities/billing.utility';
import { formatAppDateTime } from '@/utilities/date.utility';
import { formatCanonicalMoney } from '@/utilities/display-currency.utility';
import { formatNullableLimit, formatTokenCount } from '@/utilities/plan-display.utility';

const t = (key: string): string => key;
const ISO = '2027-01-06T12:34:56Z';

describe.each([
  ['en', '50,000', /Jan 6, 2027/u],
  ['de', '50.000', /06\.01\.2027/u],
  ['ar', new Intl.NumberFormat('ar').format(50_000), /2027/u],
])('billing formats in the app language: %s', (locale, number, date) => {
  it('writes numbers the way the language does', () => {
    expect(formatTokenCount(50_000, locale)).toBe(number);
    expect(formatNullableLimit(50_000, 'none', locale)).toBe(number);
    expect(formatQuotaLimit(50_000, t, locale)).toBe(number);
  });

  it('writes a date and time without seconds', () => {
    const text = formatAppDateTime(ISO, locale);
    expect(text).toMatch(date);
    expect(text).toMatch(/:34/u);
    expect(text).not.toMatch(/34.?56/u);
  });

  it('keeps the fallback for no date', () => {
    expect(formatAppDateTime(null, locale)).toBe('—');
    expect(formatAppDateTime('nonsense', locale, 'x')).toBe('x');
  });
});

/** The live "converted from" line read `$US 120.00` in Arabic: the sign moved to the wrong side. */
describe('display currency amounts in right-to-left text', () => {
  const view = {
    canonicalAmountMinor: 12_000,
    canonicalCurrency: 'USD',
    displayAmountMinor: 600_000,
    displayCurrency: 'EGP',
    approximate: true,
  } as LocalizedMoneyView;

  it('keeps the converted-from amount in one left-to-right run for ar', () => {
    const text = formatCanonicalMoney(view, 'ar') ?? '';
    expect(text.startsWith('\u2066')).toBe(true);
    expect(text.endsWith('\u2069')).toBe(true);
    expect(text).toContain('US$');
  });

  it('leaves English and German amounts unchanged', () => {
    expect(formatCanonicalMoney(view, 'en')).toBe('$120.00');
    expect(formatCanonicalMoney(view, 'de')).not.toContain('\u2066');
  });
});
