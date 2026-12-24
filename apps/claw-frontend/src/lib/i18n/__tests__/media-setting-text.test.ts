import { readFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { REGISTRY_SETTINGS_API_BASES } from '@/constants/registry-settings.constants';
import { Locale } from '@/enums/locale.enum';
import { REGISTRY_SETTING_GROUP_TRANSLATIONS } from '@/lib/i18n/locales/registry-setting-group-translations';
import { REGISTRY_SETTING_SCOPE_TRANSLATIONS } from '@/lib/i18n/locales/registry-setting-scope-translations';
import { REGISTRY_SETTING_TEXT } from '@/lib/i18n/locales/registry-setting-text-translations';
import { REGISTRY_SETTING_UNIT_TRANSLATIONS } from '@/lib/i18n/locales/registry-setting-unit-translations';

const IMAGE_SETTINGS = path.resolve(
  __dirname,
  '../../../../../claw-image-service/src/modules/tunable-settings',
);
const LOCALES = Object.values(Locale);

const KEY_FILES = [
  'tunable-settings/constants/media-setting-keys.constants.ts',
  'audio-generation/constants/audio-setting-keys.constants.ts',
];

function mediaKeys(): string[] {
  return KEY_FILES.flatMap((file) => {
    const source = readFileSync(path.join(IMAGE_SETTINGS, '..', file), 'utf8');
    return [...source.matchAll(/:\s*'(media\.[^']+)'/gu)].map((match) => match[1] ?? '');
  });
}

function constants(name: string): string[] {
  const source = readFileSync(path.join(IMAGE_SETTINGS, 'constants', name), 'utf8');
  return [...source.matchAll(/:\s*'(Media: [^']+)'/gu)].map((match) => match[1] ?? '');
}

describe('media registry text', () => {
  it('serves the media scope from /admin/media', () => {
    expect(REGISTRY_SETTINGS_API_BASES.media).toBe('/admin/media/tunable-settings');
    expect(REGISTRY_SETTING_SCOPE_TRANSLATIONS.media).toBeDefined();
  });

  it('has a title and a description in every locale for every media key', () => {
    const keys = mediaKeys();
    expect(keys.length).toBeGreaterThan(40);
    for (const key of keys) {
      const entry = REGISTRY_SETTING_TEXT[key];
      expect(entry, `${key} has no text`).toBeDefined();
      for (const locale of LOCALES) {
        expect(entry?.title[locale]?.trim(), `${key} title ${locale}`).toBeTruthy();
        expect(entry?.description[locale]?.trim(), `${key} description ${locale}`).toBeTruthy();
      }
    }
  });

  it('has no text for a key the server does not register', () => {
    const keys = new Set(mediaKeys());
    const extra = Object.keys(REGISTRY_SETTING_TEXT).filter(
      (key) => key.startsWith('media.') && !keys.has(key),
    );
    expect(extra).toEqual([]);
  });

  it('translates every media group heading', () => {
    const groups = constants('tunable-settings.constants.ts');
    expect(groups.length).toBeGreaterThan(0);
    for (const group of groups) {
      expect(REGISTRY_SETTING_GROUP_TRANSLATIONS[group], group).toBeDefined();
    }
  });

  it('translates the units the media settings use', () => {
    const source = readFileSync(path.join(IMAGE_SETTINGS, 'settings/media.settings.ts'), 'utf8');
    const units = new Set([...source.matchAll(/unit:\s*'([^']+)'/gu)].map((m) => m[1] ?? ''));
    for (const unit of units) {
      expect(REGISTRY_SETTING_UNIT_TRANSLATIONS[unit], unit).toBeDefined();
    }
  });
});
