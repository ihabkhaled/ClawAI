import { describe, expect, it } from 'vitest';

import { Locale } from '@/enums/locale.enum';
import { getDictionary } from '@/lib/i18n/translations';

function flatten(
  value: unknown,
  prefix: string,
  out: Record<string, string>,
): Record<string, string> {
  if (typeof value === 'string') {
    out[prefix] = value;
    return out;
  }
  for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
    flatten(child, prefix === '' ? key : `${prefix}.${key}`, out);
  }
  return out;
}

const placeholders = (text: string): string[] =>
  [...text.matchAll(/\{(\w+)\}/g)].map((match) => match[1] ?? '').toSorted();

describe('Deep research in chat: 13 languages', () => {
  const english = flatten(getDictionary(Locale.EN).deepResearchChat, '', {});
  const others = Object.values(Locale).filter((locale) => locale !== Locale.EN);

  it.each(others)('%s has every key, every placeholder, and its own words', (locale) => {
    const translated = flatten(getDictionary(locale).deepResearchChat, '', {});
    expect(Object.keys(translated).toSorted()).toEqual(Object.keys(english).toSorted());
    for (const [key, text] of Object.entries(english)) {
      expect(placeholders(translated[key] ?? '')).toEqual(placeholders(text));
      expect(translated[key]?.trim().length).toBeGreaterThan(0);
    }
    expect(translated['mode.label']).not.toBe(english['mode.label']);
  });

  it('never names a provider, a vendor or an internal target', () => {
    const all = Object.values(Locale).flatMap((locale) =>
      Object.values(flatten(getDictionary(locale).deepResearchChat, '', {})),
    );
    expect(all.filter((text) => /serp|apify|serpent|gemini|openai|85|funnel/i.test(text))).toEqual(
      [],
    );
  });
});
