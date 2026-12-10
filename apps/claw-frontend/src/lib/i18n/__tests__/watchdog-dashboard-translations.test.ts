import { describe, expect, it } from 'vitest';

import { Locale } from '@/enums/locale.enum';
import { WATCHDOG_DASHBOARD_TRANSLATIONS } from '@/lib/i18n/locales/watchdog-dashboard-translations';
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

const placeholders = (text: string): string[] => (text.match(/\{\w+\}/g) ?? []).sort();
const english = flatten(WATCHDOG_DASHBOARD_TRANSLATIONS[Locale.EN]);

describe('watchdog dashboard translations', () => {
  it.each(Object.values(Locale))('%s has every key with the same placeholders', (locale) => {
    const flat = flatten(WATCHDOG_DASHBOARD_TRANSLATIONS[locale]);
    expect(Object.keys(flat).sort()).toEqual(Object.keys(english).sort());
    for (const [key, value] of Object.entries(flat)) {
      expect(value.trim(), `${locale}.${key}`).not.toBe('');
      expect(placeholders(value), `${locale}.${key}`).toEqual(placeholders(english[key] ?? ''));
    }
  });

  it.each(Object.values(Locale).filter((locale) => locale !== Locale.EN))(
    '%s is a translation, not the English text',
    (locale) => {
      const copied = Object.entries(flatten(WATCHDOG_DASHBOARD_TRANSLATIONS[locale]))
        // "Dashboard" is the ordinary word in some of these languages.
        .filter(([key, value]) => key !== 'nav' && value === english[key])
        .map(([key]) => key);
      expect(copied).toEqual([]);
    },
  );

  it.each(Object.values(Locale))('%s wires the copy into its dictionary', (locale) => {
    expect(getDictionary(locale).adminWatchdog.dashboard).toBe(
      WATCHDOG_DASHBOARD_TRANSLATIONS[locale],
    );
  });

  it('does not tie the empty "needs attention" list to the selected period', () => {
    expect(english['attention.empty']).not.toMatch(/period/i);
  });
});
