import { describe, expect, it } from 'vitest';

import { PLUGIN_ERROR_KEYS } from '@/constants/plugin-installs.constants';
import { PLUGIN_OAUTH_REASON_KEYS } from '@/constants/plugin-oauth.constants';
import { Locale } from '@/enums/locale.enum';
import { PLUGIN_OAUTH_TRANSLATIONS } from '@/lib/i18n/locales/plugin-oauth-translations';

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
const PREFIX = 'pluginsOAuth.';

describe('plugin OAuth translations', () => {
  const english = flatten(PLUGIN_OAUTH_TRANSLATIONS[Locale.EN]);

  it('has an entry for every one of the 13 locales', () => {
    expect(Object.keys(PLUGIN_OAUTH_TRANSLATIONS).sort()).toEqual(Object.values(Locale).sort());
  });

  it.each(Object.values(Locale).filter((locale) => locale !== Locale.EN))(
    '%s has every key, keeps every placeholder, and is a real translation',
    (locale) => {
      const translated = flatten(PLUGIN_OAUTH_TRANSLATIONS[locale]);
      expect(Object.keys(translated).sort()).toEqual(Object.keys(english).sort());
      for (const [key, text] of Object.entries(translated)) {
        expect(text.trim().length).toBeGreaterThan(0);
        expect(placeholders(text)).toEqual(placeholders(english[key] ?? ''));
        expect(text, `${locale}: ${key} is still English`).not.toBe(english[key]);
      }
    },
  );

  it('defines every pluginsOAuth key the constants point at, both OAuth errors included', () => {
    expect(PLUGIN_ERROR_KEYS.PLUGIN_OAUTH_NOT_SUPPORTED).toBe('pluginsOAuth.errors.notSupported');
    expect(PLUGIN_ERROR_KEYS.PLUGIN_OAUTH_NOT_CONFIGURED).toBe('pluginsOAuth.errors.notConfigured');
    const used = [
      ...Object.values(PLUGIN_ERROR_KEYS),
      ...Object.values(PLUGIN_OAUTH_REASON_KEYS),
    ].filter((key) => key.startsWith(PREFIX));
    for (const key of used) {
      expect(english[key.slice(PREFIX.length)], key).toBeTruthy();
    }
  });
});
