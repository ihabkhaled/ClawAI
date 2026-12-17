import { describe, expect, it } from 'vitest';

import { Locale } from '@/enums/locale.enum';
import { getDictionary } from '@/lib/i18n/translations';

const params = (text: string): string[] =>
  [...text.matchAll(/\{(\w+)\}/g)].map((match) => match[1] ?? '').toSorted();

describe('Deep research plan translations', () => {
  const english = getDictionary(Locale.EN).deepResearchPlan;

  it.each(Object.values(Locale))('%s has every string, with the same placeholders', (locale) => {
    const own = getDictionary(locale).deepResearchPlan;

    for (const group of ['line', 'admin'] as const) {
      for (const [key, value] of Object.entries(english[group])) {
        const text = (own[group] as Record<string, string>)[key];
        expect(text, `${locale} ${group}.${key}`).toBeTruthy();
        expect(params(text ?? '')).toEqual(params(value));
      }
    }
  });

  it('names the count and the price in the price line, and writes no number in any language', () => {
    for (const locale of Object.values(Locale)) {
      const { line } = getDictionary(locale).deepResearchPlan;

      expect(params(line.limitedWithPrice)).toEqual(['count', 'price']);
      expect(params(line.limited)).toEqual(['count']);
      expect(line.unlimited).not.toMatch(/\d/u);
    }
  });

  it.each([Locale.AR, Locale.FA])('%s is translated, not copied from English', (locale) => {
    expect(getDictionary(locale).deepResearchPlan.line.unlimited).not.toBe(english.line.unlimited);
  });
});
