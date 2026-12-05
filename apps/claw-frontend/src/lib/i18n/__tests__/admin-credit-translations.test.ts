import { describe, expect, it } from 'vitest';

import { Locale } from '@/enums/locale.enum';
import { ADMIN_CREDIT_TRANSLATIONS } from '@/lib/i18n/locales/admin-credit-translations';
import { getDictionary } from '@/lib/i18n/translations';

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

const english = flatten(ADMIN_CREDIT_TRANSLATIONS[Locale.EN]);

describe('admin-credit translations', () => {
  it('defines all 13 locales', () => {
    expect(Object.keys(ADMIN_CREDIT_TRANSLATIONS).sort()).toEqual(Object.values(Locale).sort());
  });

  it.each(Object.values(Locale))('%s has every key and no empty value', (locale) => {
    const flat = flatten(ADMIN_CREDIT_TRANSLATIONS[locale]);
    expect(Object.keys(flat).sort()).toEqual(Object.keys(english).sort());
    for (const [key, value] of Object.entries(flat)) {
      expect(value.trim(), `${locale}.${key}`).not.toBe('');
    }
  });

  it.each(Object.values(Locale).filter((locale) => locale !== Locale.EN))(
    '%s is a translation, not the English text',
    (locale) => {
      const flat = flatten(ADMIN_CREDIT_TRANSLATIONS[locale]);
      const copied = Object.entries(flat)
        .filter(([key, value]) => value === english[key])
        .map(([key]) => key);
      expect(copied).toEqual([]);
    },
  );

  it.each(Object.values(Locale))('%s wires the copy into its dictionary', (locale) => {
    const dictionary = getDictionary(locale);
    const entry = ADMIN_CREDIT_TRANSLATIONS[locale];
    expect(dictionary.adminCredit).toBe(entry.admin);
    expect(dictionary.nav.adminCredit).toBe(entry.navigationLabel);
  });
});
