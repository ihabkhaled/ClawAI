import { describe, expect, it } from 'vitest';

import { Locale } from '@/enums/locale.enum';
import { ABUSE_DEFENSE_TRANSLATIONS } from '@/lib/i18n/locales/abuse-defense-translations';
import { getDictionary } from '@/lib/i18n/translations';

const PLACEHOLDER = /\{(\w+)\}/gu;

function flatten(value: unknown, prefix = ''): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, inner] of Object.entries(value as Record<string, unknown>)) {
    if (typeof inner === 'string') {
      out[`${prefix}${key}`] = inner;
    } else {
      Object.assign(out, flatten(inner, `${prefix}${key}.`));
    }
  }
  return out;
}

const placeholders = (text: string): string[] =>
  [...text.matchAll(PLACEHOLDER)].map((match) => match[1] ?? '').sort();

const english = flatten(ABUSE_DEFENSE_TRANSLATIONS[Locale.EN]);

describe('abuse-defence translations', () => {
  it('defines all 13 locales', () => {
    expect(Object.keys(ABUSE_DEFENSE_TRANSLATIONS).sort()).toEqual(Object.values(Locale).sort());
  });

  it.each(Object.values(Locale))(
    '%s has every key, no empty value and the same placeholders',
    (locale) => {
      const flat = flatten(ABUSE_DEFENSE_TRANSLATIONS[locale]);
      expect(Object.keys(flat).sort()).toEqual(Object.keys(english).sort());
      for (const [key, value] of Object.entries(flat)) {
        expect(value.trim(), `${locale}.${key}`).not.toBe('');
        expect(placeholders(value), `${locale}.${key}`).toEqual(placeholders(english[key] ?? ''));
      }
    },
  );

  it.each(Object.values(Locale).filter((locale) => locale !== Locale.EN))(
    '%s is a translation, not the English text',
    (locale) => {
      const flat = flatten(ABUSE_DEFENSE_TRANSLATIONS[locale]);
      // `{signal}: {count}` is punctuation around two values, the same in most languages.
      const copied = Object.entries(flat)
        .filter(([key, value]) => key !== 'admin.history.evidenceItem' && value === english[key])
        .map(([key]) => key);
      expect(copied).toEqual([]);
    },
  );

  it.each(Object.values(Locale))('%s wires the copy into its dictionary', (locale) => {
    const dictionary = getDictionary(locale);
    const entry = ABUSE_DEFENSE_TRANSLATIONS[locale];
    expect(dictionary.auth.signupUnavailable).toBe(entry.signupUnavailable);
    expect(dictionary.adminAbuse).toBe(entry.admin);
    expect(dictionary.nav.adminSecurityAbuse).toBe(entry.navigationLabel);
  });
});
