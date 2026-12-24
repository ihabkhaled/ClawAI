import { describe, expect, it } from 'vitest';

import { Locale } from '@/enums/locale.enum';
import { getDictionary } from '@/lib/i18n/translations';

function flatten(value: unknown, prefix = ''): Record<string, string> {
  if (typeof value === 'string') {
    return { [prefix]: value };
  }
  if (typeof value !== 'object' || value === null) {
    return {};
  }
  return Object.entries(value).reduce<Record<string, string>>(
    (all, [key, child]) => ({
      ...all,
      ...flatten(child, prefix === '' ? key : `${prefix}.${key}`),
    }),
    {},
  );
}

const placeholders = (text: string): string[] =>
  [...text.matchAll(/\{(\w+)\}/gu)].map((match) => match[1] ?? '').sort();

const EN = flatten(getDictionary(Locale.EN).videoProject);

describe('videoProject translations', () => {
  it.each(Object.values(Locale))(
    '%s has every key, filled, with the same placeholders',
    (locale) => {
      const words = flatten(getDictionary(locale).videoProject);
      expect(Object.keys(words).sort()).toEqual(Object.keys(EN).sort());
      for (const [key, text] of Object.entries(words)) {
        expect(text.trim().length, key).toBeGreaterThan(0);
        expect(placeholders(text), key).toEqual(placeholders(EN[key] ?? ''));
      }
    },
  );

  it('is written in the script of the language', () => {
    expect(getDictionary(Locale.AR).videoProject.actions.start).toMatch(/[\u0600-\u06FF]/u);
    expect(getDictionary(Locale.ZH).videoProject.actions.start).toMatch(/[\u4E00-\u9FFF]/u);
  });
});
