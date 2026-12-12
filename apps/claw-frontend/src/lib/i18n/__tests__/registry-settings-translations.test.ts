import { describe, expect, it } from 'vitest';

import { Locale } from '@/enums/locale.enum';
import { REGISTRY_SETTINGS_TRANSLATIONS } from '@/lib/i18n/locales/registry-settings-translations';

const PLACEHOLDER = /\{(\w+)\}/g;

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

const english = flatten(REGISTRY_SETTINGS_TRANSLATIONS[Locale.EN].section);
// Words several languages share with English (Normal, Version, General).
const COGNATES = new Set(['danger.none', 'fact.version', 'ungrouped']);
const placeholders = (text: string): string[] =>
  [...text.matchAll(PLACEHOLDER)].map((m) => m[1] ?? '').sort();

describe('registry settings translations', () => {
  it('defines the page for all 13 locales', () => {
    expect(Object.keys(REGISTRY_SETTINGS_TRANSLATIONS).sort()).toEqual(
      Object.values(Locale).sort(),
    );
  });

  it.each(Object.values(Locale))(
    '%s has every key, no empty value and the same placeholders',
    (locale) => {
      const entry = REGISTRY_SETTINGS_TRANSLATIONS[locale];
      expect(entry.navigationLabel.trim()).not.toBe('');
      const flat = flatten(entry.section);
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
      const flat = flatten(REGISTRY_SETTINGS_TRANSLATIONS[locale].section);
      const copied = Object.entries(flat)
        .filter(([key, value]) => !COGNATES.has(key) && value === english[key])
        .map(([key]) => key);
      expect(copied).toEqual([]);
    },
  );
});
