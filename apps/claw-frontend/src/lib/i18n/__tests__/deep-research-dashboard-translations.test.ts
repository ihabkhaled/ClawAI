import { describe, expect, it } from 'vitest';

import { Locale } from '@/enums/locale.enum';
import { getDictionary } from '@/lib/i18n/translations';

const leaves = (value: unknown, prefix = ''): Map<string, string> => {
  const out = new Map<string, string>();
  for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
    const path = prefix === '' ? key : `${prefix}.${key}`;
    if (typeof child === 'string') {
      out.set(path, child);
    } else {
      for (const [inner, text] of leaves(child, path)) {
        out.set(inner, text);
      }
    }
  }
  return out;
};

const dashboard = (locale: Locale): Map<string, string> =>
  leaves(getDictionary(locale).deepResearchDashboard);

const placeholders = (text: string): string[] =>
  [...text.matchAll(/\{(\w+)\}/gu)].map((m) => m[1] ?? '').sort();

describe('deepResearchDashboard translations', () => {
  const english = dashboard(Locale.EN);

  it('has a text for every key in all 13 languages, with the same placeholders', () => {
    const locales = Object.values(Locale);
    expect(locales).toHaveLength(13);
    for (const locale of locales) {
      const texts = dashboard(locale);
      expect([...texts.keys()].sort()).toEqual([...english.keys()].sort());
      for (const [key, text] of texts) {
        expect(text.trim(), `${locale} ${key}`).not.toBe('');
        expect(placeholders(text), `${locale} ${key}`).toEqual(
          placeholders(english.get(key) ?? ''),
        );
      }
    }
  });

  it('translates outside English', () => {
    for (const locale of Object.values(Locale).filter((value) => value !== Locale.EN)) {
      const same = [...dashboard(locale)].filter(([key, text]) => english.get(key) === text);
      expect(same.length, `${locale} left ${String(same.length)} English texts`).toBeLessThan(15);
    }
  });
});
