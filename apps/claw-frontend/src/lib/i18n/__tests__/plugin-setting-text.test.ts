import { readFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import {
  PLUGIN_SETTING_LABEL_KEYS,
  PLUGIN_SETTING_UNITS,
} from '@/constants/plugin-installs.constants';
import { Locale } from '@/enums/locale.enum';
import { PLUGIN_SETTING_TEXT } from '@/lib/i18n/locales/registry-setting-text/plugin';
import { REGISTRY_SETTING_UNIT_TRANSLATIONS } from '@/lib/i18n/locales/registry-setting-unit-translations';
import { pluginSettingText } from '@/utilities/plugin-setting-text.utility';

/**
 * Every key of the plugin service's `PluginSettingKey` has a title, a description and (for a number) a unit
 * in every locale in the Plugins admin tab. A key that has only the old label (`PLUGIN_SETTING_LABEL_KEYS`)
 * is allowed to keep it; a key with neither fails here, so the next setting does not ship unexplained.
 */
const ENUM_FILE = path.resolve(
  __dirname,
  '../../../../../claw-plugin-service/src/common/enums/plugin-setting-key.enum.ts',
);
const LOCALES = Object.values(Locale);
const FOREIGN = LOCALES.filter((locale) => locale !== Locale.EN);
/** Text a language really shares with English, as `key:locale:field`. */
const SAME_AS_ENGLISH = new Set<string>([]);

const KEYS = [...readFileSync(ENUM_FILE, 'utf8').matchAll(/=\s*'([A-Za-z.]+)'/g)].map(
  (match) => match[1] ?? '',
);

describe('plugin setting admin text', () => {
  it('reads every key of the service enum', () => {
    expect(KEYS.length).toBeGreaterThan(30);
    expect(new Set(KEYS).size).toBe(KEYS.length);
  });

  it('gives every key a title and a description unless it still has its older label', () => {
    const missing = KEYS.filter(
      (key) =>
        PLUGIN_SETTING_TEXT[key] === undefined && PLUGIN_SETTING_LABEL_KEYS[key] === undefined,
    );
    expect(missing).toEqual([]);
  });

  it('has no text for a key the service no longer has', () => {
    expect(Object.keys(PLUGIN_SETTING_TEXT).filter((key) => !KEYS.includes(key))).toEqual([]);
  });

  describe.each(Object.keys(PLUGIN_SETTING_TEXT))('%s', (key) => {
    const entry = PLUGIN_SETTING_TEXT[key];
    it.each(LOCALES)('has a title and a description in %s', (locale) => {
      expect(entry?.title[locale]?.trim()).toBeTruthy();
      expect(entry?.description[locale]?.trim()).toBeTruthy();
    });
    it.each(FOREIGN)('is translated, not copied from English, in %s', (locale) => {
      for (const field of ['title', 'description'] as const) {
        if (SAME_AS_ENGLISH.has(`${key}:${locale}:${field}`)) {
          continue;
        }
        expect(entry?.[field][locale]).not.toBe(entry?.[field][Locale.EN]);
      }
    });
  });

  it('gives every number a unit the shared unit dictionary can translate', () => {
    const units = new Set(Object.keys(REGISTRY_SETTING_UNIT_TRANSLATIONS));
    for (const [key, unit] of Object.entries(PLUGIN_SETTING_UNITS)) {
      expect(KEYS, key).toContain(key);
      expect(units.has(unit), `${key}: ${unit}`).toBe(true);
    }
  });

  it('shows the viewer language, falls back to English, and says nothing for an unknown key', () => {
    expect(pluginSettingText('call.timeoutMs', 'ar').unit).toBe('مللي ثانية');
    expect(pluginSettingText('oauth.discoveryTimeoutMs', 'de').title).toBe(
      PLUGIN_SETTING_TEXT['oauth.discoveryTimeoutMs']?.title.de,
    );
    expect(pluginSettingText('oauth.discoveryTimeoutMs', 'xx').title).toBe(
      PLUGIN_SETTING_TEXT['oauth.discoveryTimeoutMs']?.title.en,
    );
    expect(pluginSettingText('custom.unknown', 'en')).toEqual({
      title: null,
      description: null,
      unit: null,
    });
  });
});
