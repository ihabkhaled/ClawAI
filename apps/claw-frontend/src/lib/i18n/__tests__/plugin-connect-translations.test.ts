import { describe, expect, it } from 'vitest';

import { Locale } from '@/enums/locale.enum';
import { PLUGIN_CONNECT_TRANSLATIONS } from '@/lib/i18n/locales/plugin-connect-translations';

function flatten(value: unknown, prefix = ''): Record<string, string> {
  if (typeof value === 'string') {
    return { [prefix]: value };
  }
  return Object.entries(value as Record<string, unknown>).reduce<Record<string, string>>(
    (acc, [key, child]) => ({
      ...acc,
      ...flatten(child, prefix === '' ? key : `${prefix}.${key}`),
    }),
    {},
  );
}

const placeholders = (text: string): string[] => (text.match(/\{\w+\}/gu) ?? []).sort();

/** Words that are the same in several languages, or technical names kept as they are. */
const MAY_MATCH_ENGLISH = /(^|\.)(clientId|clientSecret|name|oauth|pkce|callbackLabel)$/u;

describe('platform connection translations', () => {
  const english = flatten(PLUGIN_CONNECT_TRANSLATIONS[Locale.EN]);

  it('has an entry for every one of the 13 locales', () => {
    expect(Object.keys(PLUGIN_CONNECT_TRANSLATIONS).sort()).toEqual(Object.values(Locale).sort());
  });

  it.each(Object.values(Locale).filter((locale) => locale !== Locale.EN))(
    '%s has every key, keeps every placeholder, and is a real translation',
    (locale) => {
      const translated = flatten(PLUGIN_CONNECT_TRANSLATIONS[locale]);
      expect(Object.keys(translated).sort()).toEqual(Object.keys(english).sort());
      let copied = 0;
      for (const [key, text] of Object.entries(translated)) {
        expect(text.trim().length, `${locale}: ${key}`).toBeGreaterThan(0);
        expect(placeholders(text), `${locale}: ${key}`).toEqual(placeholders(english[key] ?? ''));
        if (text === english[key] && !MAY_MATCH_ENGLISH.test(key)) {
          copied += 1;
        }
      }
      // A word or two (a product name, "OK") can match; a block left in English cannot.
      expect(copied, `${locale}: left in English`).toBeLessThanOrEqual(8);
    },
  );

  it('names the platform and the time through placeholders, never by concatenation', () => {
    expect(english['card.title']).toContain('{value}');
    expect(english['card.timeLeft']).toContain('{value}');
    expect(english['consent.readTitle']).toContain('{value}');
    expect(english['consent.changeTitle']).toContain('{value}');
  });

  it('the read and change wording is the owner-approved sentence', () => {
    expect(english['consent.readTitle']).toBe('ClawAI wants to read from {value}');
    expect(english['consent.changeTitle']).toBe('ClawAI wants to change something in {value}');
  });
});
