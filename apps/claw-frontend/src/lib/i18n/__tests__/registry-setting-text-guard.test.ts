import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { REGISTRY_SETTINGS_API_BASES } from '@/constants/registry-settings.constants';
import { Locale } from '@/enums/locale.enum';
import { REGISTRY_SETTING_GROUP_TRANSLATIONS } from '@/lib/i18n/locales/registry-setting-group-translations';
import { REGISTRY_SETTING_TEXT } from '@/lib/i18n/locales/registry-setting-text-translations';
import { REGISTRY_SETTING_UNIT_TRANSLATIONS } from '@/lib/i18n/locales/registry-setting-unit-translations';
import type { RegistrySettingLocaleTexts } from '@/types/registry-settings-i18n.types';

/**
 * The admin settings page shows each registered setting's title and description, its group heading and its
 * unit in the viewer's language. The English text lives in each service's registry, so this guard reads those
 * source files and fails when a registered key, group or unit has no text in every locale: the next registry
 * key fails here instead of shipping in English. A new service scope is one more row in SCOPES, one more entry in
 * REGISTRY_SETTINGS_API_BASES and one more text file; the two last tests below fail when any of the three is missing.
 * A scope may hold a hyphen (`thread-generation`): its keys start `thread-generation.`, its settings file is
 * `thread-generation.settings.ts` and its text file `registry-setting-text/thread-generation.ts`.
 */
const APPS = path.resolve(__dirname, '../../../../..');
const SETTINGS_DIR = 'src/modules/tunable-settings/settings';
const SCOPES = [
  { scope: 'auth', service: 'claw-auth-service', files: ['auth.settings.ts'] },
  { scope: 'payment', service: 'claw-payment-service', files: ['payment.settings.ts'] },
  { scope: 'routing', service: 'claw-routing-service', files: ['routing.settings.ts'] },
  { scope: 'chat', service: 'claw-chat-service', files: ['chat.settings.ts'] },
  { scope: 'threads', service: 'claw-threads-service', files: ['threads.settings.ts'] },
  {
    scope: 'thread-generation',
    service: 'claw-thread-generation-service',
    files: ['thread-generation.settings.ts'],
  },
  { scope: 'file', service: 'claw-file-service', files: ['file.settings.ts'] },
  {
    scope: 'research',
    service: 'claw-research-service',
    files: [
      'research.settings.ts',
      'deep-worker.settings.ts',
      'deep-discovery.settings.ts',
      'deep-free.settings.ts',
      'deep-job.settings.ts',
      'vendor-read.settings.ts',
      'deep-admission.settings.ts',
      'deep-planner.settings.ts',
    ],
  },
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
  'file-service',
  'Thread',
  '"too many comments"',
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
  'unit:%:de',
  'unit:%:es',
  'unit:%:fr',
  'unit:%:hi',
  'unit:%:it',
  'unit:%:ja',
  'unit:%:pt',
  'unit:%:ru',
  'unit:%:th',
  'unit:%:zh',
  'unit:MB:de',
  'unit:MB:es',
  'unit:MB:it',
  'unit:MB:ja',
  'unit:MB:pt',
  'unit:MB:zh',
  'unit:links:it',
  'unit:links:pt',
  'unit:questions:fr',
  'unit:notes:fr',
  'unit:minutes:fr',
  'unit:sources:fr',
  'unit:tokens:es',
  'unit:tokens:pt',
  'unit:micro-USD:es',
  'unit:micro-USD:fr',
  'unit:micro-USD:it',
  'unit:micro-USD:pt',
  'unit:minutes:fr',
  'unit:pages:fr',
  'unit:bytes:es',
  'unit:bytes:pt',
  'unit:prompts:es',
  'unit:prompts:fr',
  'unit:prompts:pt',
  'unit:links:it',
  'unit:links:pt',
  'unit:sources:fr',
  'unit:pixels:fr',
  'unit:pixels:pt',
  'unit:megapixels:pt',
  'group:Sessions:fr',
  'group:Notifications:fr',
  'group:Plugins:de',
  'group:Plugins:fr',
  'group:Plugins:pt',
  'group:Community:de',
]);

type SourceSetting = { key: string; group: string; unit: string; description: string };

function unescapeLiteral(text: string): string {
  return text.replaceAll(/\\(.)/gu, '$1');
}

/** A setting is declared with `defineSetting({` or with a local wrapper such as `intSetting({` or `workerSetting({` around it. */
function settingBlocks(source: string): string[] {
  return source
    .split(/(?:defineSetting|[a-z]+Setting)\(\{/u)
    .slice(1)
    .filter((block) => !/^\s*key:\s*input\.key\b/u.test(block));
}

/** A group is a literal, or a `const NAME = '...'` declared in the same file. */
function readGroup(block: string, source: string): string {
  const match = /group:\s*(?:'([^']*)'|([A-Z][A-Z0-9_]*))/u.exec(block);
  if (match === null) {
    // A wrapper (`workerSetting({`) sets the group itself: the file's one `const GROUP`.
    return /const GROUP = '([^']*)'/u.exec(source)?.[1] ?? '';
  }
  if (match[2] === undefined) {
    return match[1] ?? '';
  }
  const declared = [...source.matchAll(/const ([A-Z][A-Z0-9_]*) = '([^']*)'/gu)];
  return declared.find((entry) => entry[1] === match[2])?.[2] ?? '';
}

function readSettings(service: string, files: readonly string[]): SourceSetting[] {
  return files.flatMap((file) => readSettingsFile(service, file));
}

function readSettingsFile(service: string, file: string): SourceSetting[] {
  const source = readFileSync(path.join(APPS, service, SETTINGS_DIR, file), 'utf8');
  const blocks = settingBlocks(source);
  expect(blocks.length, `${file} defines no setting`).toBeGreaterThan(0);
  return blocks.map((block) => {
    const key = /key:\s*'([^']+)'/u.exec(block)?.[1] ?? '';
    const unit = /unit:\s*'([^']*)'/u.exec(block)?.[1] ?? '';
    const group = readGroup(block, source);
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

for (const { scope, service, files } of SCOPES) {
  // A frontend-only checkout has no sibling service to read and skips; a service that is there but lost its registry file fails.
  const present = existsSync(path.join(APPS, service));
  describe.skipIf(!present)(`registry setting text: ${scope}`, () => {
    const settings = present ? readSettings(service, files) : [];

    it('reads every registered key once', () => {
      const source = files
        .map((file) => readFileSync(path.join(APPS, service, SETTINGS_DIR, file), 'utf8'))
        .join('\n');
      const written = [...source.matchAll(/\bkey:\s*'([^']+)'/gu)].map((match) => match[1]);
      expect(settings.map((setting) => setting.key)).toEqual(written);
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

describe('registry setting scopes are wired end to end', () => {
  it('has a guard row and an API base for the same scopes, and a hyphen in a scope is a valid route', () => {
    const guarded = SCOPES.map((row) => row.scope).sort();
    expect(Object.keys(REGISTRY_SETTINGS_API_BASES).sort()).toEqual(guarded);
    for (const base of Object.values(REGISTRY_SETTINGS_API_BASES)) {
      expect(base).toMatch(/^\/[a-z0-9/-]+$/u);
    }
  });

  it.each(Object.keys(REGISTRY_SETTINGS_API_BASES))(
    'scope "%s" has registry setting text under its own key prefix',
    (scope) => {
      const keys = Object.keys(REGISTRY_SETTING_TEXT).filter((key) => key.startsWith(`${scope}.`));
      expect(
        keys.length,
        `scope ${scope} is served by an API base but has no setting text`,
      ).toBeGreaterThan(0);
    },
  );

  it.skipIf(!existsSync(APPS))(
    'every service that ships a registry settings file has a guard row',
    () => {
      const services = readdirSync(APPS).filter((name) =>
        existsSync(path.join(APPS, name, SETTINGS_DIR)),
      );
      const found = services.flatMap((service) =>
        readdirSync(path.join(APPS, service, SETTINGS_DIR))
          .filter((file) => file.endsWith('.settings.ts'))
          .map((file) => `${service}/${file}`),
      );
      const guarded = SCOPES.flatMap((row) => row.files.map((file) => `${row.service}/${file}`));
      expect(found.sort()).toEqual(guarded.sort());
    },
  );
});
