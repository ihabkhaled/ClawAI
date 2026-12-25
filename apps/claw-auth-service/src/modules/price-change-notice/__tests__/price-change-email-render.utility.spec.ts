import { describe, expect, it } from 'vitest';

import { BillingIntervalKind, UserLanguagePreference } from '../../../generated/prisma';
import { PRICE_CHANGE_COPY } from '../copy';
import { renderPriceChangeEmail } from '../utilities/price-change-email-render.utility';

const PLACEHOLDERS = ['{end}', '{old}', '{new}', '{credit}', '{term}'];
const input = {
  firstName: 'Pat',
  planName: '<b>Starter</b>',
  endsAt: new Date('2027-01-20T12:00:00.000Z'),
  oldAmountMinor: 500,
  newAmountMinor: 700,
  currency: 'USD',
  creditMicroUsd: 2_800_000n,
  interval: BillingIntervalKind.MONTHLY,
  siteUrl: 'https://example.test',
};

describe('the price change email', () => {
  it('has complete copy in every account language', () => {
    for (const locale of Object.values(UserLanguagePreference)) {
      const copy = PRICE_CHANGE_COPY[locale];
      expect(copy.subject).toContain('{plan}');
      for (const placeholder of PLACEHOLDERS) {
        expect(copy.body, `${locale} ${placeholder}`).toContain(placeholder);
      }
      expect(Object.values(copy.terms).every((term) => term.length > 0)).toBe(true);
    }
  });

  it('fills every value, escapes the plan name and links to billing', () => {
    const mail = renderPriceChangeEmail({ ...input, locale: UserLanguagePreference.EN });

    expect(mail.text).toContain('January 20, 2027');
    expect(mail.text).toContain('$7.00 per month (today $5.00)');
    expect(mail.text).toContain('$2.80');
    expect(mail.text).toContain('We will not charge you');
    expect(mail.text).toContain('https://example.test/billing');
    expect(mail.html).not.toContain('<b>Starter</b>');
    expect(mail.html).toContain('&lt;b&gt;Starter');
  });

  it.each(Object.values(UserLanguagePreference))('leaves no placeholder in %s', (locale) => {
    const mail = renderPriceChangeEmail({ ...input, locale });

    expect(`${mail.subject}\n${mail.text}`).not.toMatch(/\{\w+\}/u);
    expect(mail.text).toMatch(/2027|۲۰۲۷/u);
    expect(mail.html).toContain(
      locale === UserLanguagePreference.AR || locale === UserLanguagePreference.FA
        ? 'dir="rtl"'
        : 'dir="ltr"',
    );
  });
});

describe('a payment in another currency', () => {
  it.each(Object.values(UserLanguagePreference))('is announced in %s', (locale) => {
    const note = PRICE_CHANGE_COPY[locale].currencyNote;
    const mail = renderPriceChangeEmail({
      locale,
      firstName: null,
      planName: 'Starter',
      endsAt: new Date('2027-01-20T00:00:00.000Z'),
      oldAmountMinor: 500,
      newAmountMinor: 700,
      currency: 'USD',
      creditMicroUsd: 2_800_000n,
      interval: 'MONTHLY',
      siteUrl: 'https://example.test',
    });

    expect(note.length).toBeGreaterThan(10);
    if (locale !== UserLanguagePreference.EN) {
      expect(note).not.toBe(PRICE_CHANGE_COPY.EN.currencyNote);
    }
    expect(mail.text).toContain(note);
    expect(mail.html).toContain(note.replaceAll("'", '&#39;'));
  });
});
