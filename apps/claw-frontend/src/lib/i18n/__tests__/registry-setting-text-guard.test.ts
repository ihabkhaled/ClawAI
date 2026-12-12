import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { Locale } from '@/enums/locale.enum';
import { REGISTRY_SETTING_GROUP_TRANSLATIONS } from '@/lib/i18n/locales/registry-setting-group-translations';
import { REGISTRY_SETTING_TEXT } from '@/lib/i18n/locales/registry-setting-text-translations';
import { REGISTRY_SETTING_UNIT_TRANSLATIONS } from '@/lib/i18n/locales/registry-setting-unit-translations';
import type { RegistrySettingLocaleTexts } from '@/types/registry-settings-i18n.types';

/**
 * The admin settings page shows each registered setting's title and description, its group heading and its
 * unit in the viewer's language. The English text lives in each service's registry, so this guard reads those
 * source files and fails when a registered key, group or unit has no text in every locale: the next registry
 * key fails here instead of shipping in English. A new service scope is one more row in SCOPES.
 */
const APPS = path.resolve(__dirname, '../../../../..');
const SETTINGS_DIR = 'src/modules/tunable-settings/settings';
const SCOPES = [
  { scope: 'auth', service: 'claw-auth-service', file: 'auth.settings.ts' },
  { scope: 'payment', service: 'claw-payment-service', file: 'payment.settings.ts' },
  { scope: 'routing', service: 'claw-routing-service', file: 'routing.settings.ts' },
  { scope: 'chat', service: 'claw-chat-service', file: 'chat.settings.ts' },
] as const;
const LOCALES = Object.values(Locale);
const FOREIGN = LOCALES.filter((locale) => locale !== Locale.EN);
/** Names and codes that must survive translation untouched wherever the English text has them. */
const KEPT_AS_WRITTEN = [
  'JWT_REFRESH_EXPIRY',
  'Turnstile',
  'reCAPTCHA',
  'Redis',
  'GitHub',
  'Web Push',
  'auth-service',
  'payment-service',
  'chat-service',
  'Compare',
  'Consensus',
  'Escalation',
  '"Remember me"',
  '"too many AI replies in progress"',
  '"prompt library full"',
];
/** Words several languages really share with English (unit abbreviations, loanwords, one-word cognates). */
const SAME_AS_ENGLISH = new Set([
  'unit:ms:de',
  'unit:ms:es',
  'unit:ms:fr',
  'unit:ms:it',
  'unit:ms:pt',
  'unit:micro-USD:es',
  'unit:micro-USD:fr',
  'unit:micro-USD:it',
  'unit:micro-USD:pt',
  'unit:pages:fr',
  'unit:prompts:es',
  'unit:prompts:fr',
  'unit:prompts:pt',
  'group:Sessions:fr',
  'group:Notifications:fr',
  'group:Plugins:de',
  'group:Plugins:fr',
  'group:Plugins:pt',
]);

type SourceSetting = { key: string; group: string; unit: string; description: string };

function unescapeLiteral(text: string): string {
  return text.replaceAll(/\\(.)/gu, '$1');
}

function readSettings(service: string, file: string): SourceSetting[] {
  const source = readFileSync(path.join(APPS, service, SETTINGS_DIR, file), 'utf8');
  const blocks = source.split('defineSetting({').slice(1);
  expect(blocks.length, `${file} defines no setting`).toBeGreaterThan(0);
  return blocks.map((block) => {
    const key = /key:\s*'([^']+)'/u.exec(block)?.[1] ?? '';
    const unit = /unit:\s*'([^']*)'/u.exec(block)?.[1] ?? '';
    const group = /group:\s*'([^']*)'/u.exec(block)?.[1] ?? '';
    const description = /description:\s*(['"])((?:\\.|(?!\1)[^\\])*)\1/u.exec(block)?.[2];
    expect(key, `a setting in ${file} has no key`).not.toBe('');
    expect(description, `${key} has no description`).toBeDefined();
    return { key, unit, group, description: unescapeLiteral(description ?? '') };
  });
}

function missingLocales(texts: RegistrySettingLocaleTexts | undefined): string[] {
  const present = Object.entries(texts ?? {}).filter(([, text]) => text.trim() !== '');
  return LOCALES.filter((locale) => !present.some(([code]) => code === locale));
}

function copiedFromEnglish(
  texts: RegistrySettingLocaleTexts,
  kind: string,
  name: string,
): string[] {
  return FOREIGN.filter(
    (locale) => texts[locale] === texts.en && !SAME_AS_ENGLISH.has(`${kind}:${name}:${locale}`),
  );
}

function lostNames(english: string, translated: string): string[] {
  return KEPT_AS_WRITTEN.filter((name) => english.includes(name) && !translated.includes(name));
}

for (const { scope, service, file } of SCOPES) {
  // A frontend-only checkout has no sibling service to read and skips; a service that is there but lost its registry file fails.
  const present = existsSync(path.join(APPS, service));
  describe.skipIf(!present)(`registry setting text: ${scope}`, () => {
    const settings = present ? readSettings(service, file) : [];

    it('reads every registered key', () => {
      expect(settings.length).toBe(
        (
          readFileSync(path.join(APPS, service, SETTINGS_DIR, file), 'utf8').match(
            /defineSetting\(\{/gu,
          ) ?? []
        ).length,
      );
    });

    it.each(settings.map((setting) => [setting.key, setting] as const))(
      '%s has a title and a description in every locale',
      (key, setting) => {
        const entry = Object.entries(REGISTRY_SETTING_TEXT).find(([name]) => name === key)?.[1];
        expect(entry, `${key} has no entry in the registry setting text`).toBeDefined();
        if (entry === undefined) {
          return;
        }
        expect(missingLocales(entry.title), `${key} title`).toEqual([]);
        expect(missingLocales(entry.description), `${key} description`).toEqual([]);
        expect(entry.description.en, `${key}: en is the server's own text`).toBe(
          setting.description,
        );
        expect(entry.title.en.length).toBeLessThanOrEqual(60);
        for (const locale of LOCALES) {
          expect(entry.title[locale].length, `${key} title ${locale}`).toBeLessThanOrEqual(90);
          expect(
            lostNames(entry.description.en, entry.description[locale]),
            `${key} ${locale}`,
          ).toEqual([]);
        }
        expect(
          copiedFromEnglish(entry.title, 'title', key),
          `${key} title left in English`,
        ).toEqual([]);
        expect(
          copiedFromEnglish(entry.description, 'description', key),
          `${key} description left in English`,
        ).toEqual([]);
      },
    );

    it('has no text for a key the registry no longer has', () => {
      const registered = new Set(settings.map((setting) => setting.key));
      const orphans = Object.keys(REGISTRY_SETTING_TEXT).filter(
        (key) => key.startsWith(`${scope}.`) && !registered.has(key),
      );
      expect(orphans).toEqual([]);
    });

    it.each([...new Set(settings.map((setting) => setting.group))])(
      'group "%s" is translated in every locale',
      (group) => {
        const texts = Object.entries(REGISTRY_SETTING_GROUP_TRANSLATIONS).find(
          ([en]) => en === group,
        )?.[1];
        expect(texts, `group "${group}" has no translation row`).toBeDefined();
        expect(missingLocales(texts)).toEqual([]);
        expect(texts?.en).toBe(group);
        expect(
          copiedFromEnglish(texts ?? ({} as RegistrySettingLocaleTexts), 'group', group),
        ).toEqual([]);
      },
    );

    it.each([...new Set(settings.map((setting) => setting.unit).filter((unit) => unit !== ''))])(
      'unit "%s" is translated in every locale',
      (unit) => {
        const texts = Object.entries(REGISTRY_SETTING_UNIT_TRANSLATIONS).find(
          ([en]) => en === unit,
        )?.[1];
        expect(texts, `unit "${unit}" has no translation row`).toBeDefined();
        expect(missingLocales(texts)).toEqual([]);
        expect(texts?.en).toBe(unit);
        expect(
          copiedFromEnglish(texts ?? ({} as RegistrySettingLocaleTexts), 'unit', unit),
        ).toEqual([]);
      },
    );
  });
}
