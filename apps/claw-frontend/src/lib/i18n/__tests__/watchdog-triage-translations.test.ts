import { describe, expect, it } from 'vitest';

import { Locale } from '@/enums/locale.enum';
import { WATCHDOG_TRIAGE_TRANSLATIONS } from '@/lib/i18n/locales/watchdog-triage-translations';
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

function placeholders(value: string): string[] {
  return (value.match(/\{\w+\}/g) ?? []).sort();
}

const english = flatten(WATCHDOG_TRIAGE_TRANSLATIONS[Locale.EN]);

describe('watchdog triage translations', () => {
  it.each(Object.values(Locale))('%s has every key and the same placeholders', (locale) => {
    const flat = flatten(WATCHDOG_TRIAGE_TRANSLATIONS[locale]);
    expect(Object.keys(flat).sort()).toEqual(Object.keys(english).sort());
    for (const [key, value] of Object.entries(flat)) {
      expect(value.trim(), `${locale}.${key}`).not.toBe('');
      expect(placeholders(value), `${locale}.${key}`).toEqual(placeholders(english[key] ?? ''));
    }
  });

  it.each(Object.values(Locale).filter((locale) => locale !== Locale.EN))(
    '%s is a translation, not the English text',
    (locale) => {
      const flat = flatten(WATCHDOG_TRIAGE_TRANSLATIONS[locale]);
      const copied = Object.entries(flat)
        .filter(([key, value]) => value === english[key])
        .map(([key]) => key);
      expect(copied).toEqual([]);
    },
  );

  it.each(Object.values(Locale))('%s wires the copy into its dictionary', (locale) => {
    expect(getDictionary(locale).adminWatchdog.triage).toBe(WATCHDOG_TRIAGE_TRANSLATIONS[locale]);
  });
});
