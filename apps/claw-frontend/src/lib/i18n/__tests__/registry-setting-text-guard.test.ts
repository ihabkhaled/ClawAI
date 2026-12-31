import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { REGISTRY_SETTINGS_API_BASES } from '@/constants/registry-settings.constants';
import { Locale } from '@/enums/locale.enum';
import { REGISTRY_SETTING_GROUP_TRANSLATIONS } from '@/lib/i18n/locales/registry-setting-group-translations';
import { REGISTRY_SETTING_SCOPE_TRANSLATIONS } from '@/lib/i18n/locales/registry-setting-scope-translations';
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
 *
 * `files` are read as text. `declared` files build their settings with a helper (`flag('convert.pdf.merge.enabled', ...)`),
 * so they are run and the guard reads the definitions they really export. `prefixes` are the keys a scope serves
 * besides its own (file-service also serves `convert.*`).
 */
const APPS = path.resolve(__dirname, '../../../../..');
const REPO = path.resolve(APPS, '..');
const SETTINGS_DIR = 'src/modules/tunable-settings/settings';
const CONVERT_SETTINGS = [
  'archive',
  'assemble',
  'audio',
  'compare',
  'convert-worker',
  'data',
  'image',
  'mail-merge',
  'motion',
  'ocr',
  'office-edit',
  'pdf',
  'slideshow',
  'video',
].map((name) => `packages/shared-convert/src/settings/${name}.settings.ts`);
const OUTPUT_VERIFY_SETTINGS = 'packages/shared-output-verify/src/verify.settings.ts';
/** These only join registries that are guarded file by file; running them would load a whole service. */
const JOINED_REGISTRIES = [
  'apps/claw-file-service/src/modules/tunable-settings/settings/hosted.settings.ts',
  'apps/claw-file-generation-service/src/modules/tunable-settings/settings/file-generation-host.settings.ts',
  // Its definitions are spread into the media registry, which the `media` row below runs.
  'apps/claw-image-service/src/modules/audio-generation/settings/audio.settings.ts',
];
type ScopeRow = {
  scope: string;
  service: string;
  files: readonly string[];
  declared?: readonly string[];
  prefixes?: readonly string[];
};
const SCOPES: readonly ScopeRow[] = [
  {
    scope: 'auth',
    service: 'claw-auth-service',
    files: ['auth.settings.ts'],
    declared: [
      'apps/claw-auth-service/src/modules/price-change-notice/settings/price-change-notice.settings.ts',
      'apps/claw-auth-service/src/modules/quota/settings/file-quota.settings.ts',
      'apps/claw-auth-service/src/modules/deep-research-allowance/settings/deep-research-retention.settings.ts',
      'apps/claw-auth-service/src/modules/deep-research-allowance/settings/deep-research-option.settings.ts',
    ],
  },
  { scope: 'payment', service: 'claw-payment-service', files: ['payment.settings.ts'] },
  {
    scope: 'routing',
    service: 'claw-routing-service',
    files: ['routing.settings.ts'],
    declared: [
      'apps/claw-routing-service/src/modules/routing/settings/file-understanding.settings.ts',
      'apps/claw-routing-service/src/modules/router-models/settings/access-class.settings.ts',
    ],
  },
  { scope: 'chat', service: 'claw-chat-service', files: ['chat.settings.ts'] },
  { scope: 'connector', service: 'claw-connector-service', files: ['connector.settings.ts'] },
  { scope: 'threads', service: 'claw-threads-service', files: ['threads.settings.ts'] },
  {
    scope: 'thread-generation',
    service: 'claw-thread-generation-service',
    files: ['thread-generation.settings.ts'],
  },
  {
    scope: 'file',
    service: 'claw-file-service',
    files: ['file.settings.ts'],
    declared: [
      'apps/claw-file-service/src/modules/file-manage/settings/file-manage.settings.ts',
      'apps/claw-file-service/src/modules/file-transform/settings/file-transform.settings.ts',
      'apps/claw-file-service/src/modules/compose/settings/compose.settings.ts',
      ...CONVERT_SETTINGS,
      OUTPUT_VERIFY_SETTINGS,
    ],
    prefixes: ['convert.', 'office-edit.', 'output.'],
  },
  {
    scope: 'filegen',
    service: 'claw-file-generation-service',
    files: [],
    declared: [
      'document-translation/settings/document-translation.settings.ts',
      'file-generation/constants/file-generation.settings.ts',
      'file-generation/constants/file-render.settings.ts',
      'niche-formats/settings/niche-formats.settings.ts',
      'project-bundle/settings/project-bundle.settings.ts',
      'visuals/settings/visuals.settings.ts',
    ].map((file) => `apps/claw-file-generation-service/src/modules/${file}`),
    prefixes: ['doctranslate.', 'filerender.', 'niche.', 'project.', 'visuals.'],
  },
  {
    scope: 'delivery',
    service: 'claw-workspace-service',
    files: [],
    declared: [
      'apps/claw-workspace-service/src/modules/tunable-settings/settings/delivery.settings.ts',
    ],
  },
  {
    scope: 'platform-media',
    service: 'claw-live-service',
    files: [],
    declared: [
      'apps/claw-live-service/src/modules/tunable-settings/settings/platform-media.settings.ts',
      'apps/claw-live-service/src/modules/tunable-settings/settings/highlight-cost.settings.ts',
    ],
    prefixes: ['highlight-cost.'],
  },
  {
    scope: 'incident',
    service: 'claw-incident-service',
    files: ['incident.settings.ts'],
  },
  {
    scope: 'media',
    service: 'claw-image-service',
    files: [],
    declared: ['apps/claw-image-service/src/modules/tunable-settings/settings/media.settings.ts'],
  },
  { scope: 'agent', service: 'claw-agent-service', files: ['agent.settings.ts'] },
  {
    scope: 'watchdog',
    service: 'claw-security-watchdog',
    files: [],
    declared: ['apps/claw-security-watchdog/src/evidence/evidence.settings.ts'],
  },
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
      'deep-alerts.settings.ts',
      'deep-disclosure.settings.ts',
      'deep-reuse.settings.ts',
      'deep-report.settings.ts',
      'deep-share.settings.ts',
    ],
  },
];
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
/** The English text uses the word, not the name: "Compare two files" is not the Compare feature. */
const PLAIN_WORDS = new Set(['convert.compare.enabled:Compare']);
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
  'unit:dB:de',
  'unit:dB:es',
  'unit:dB:fr',
  'unit:dB:it',
  'unit:dB:pt',
  'unit:kbit/s:de',
  'unit:kbit/s:es',
  'unit:kbit/s:fr',
  'unit:kbit/s:it',
  'unit:kbit/s:pt',
  'unit:aliases:pt',
  'unit:dpi:de',
  'unit:dpi:it',
  'unit:dpi:pt',
  'unit:formats:fr',
  'unit:series:es',
  'unit:points:fr',
  'unit:megabytes:es',
  'unit:megabytes:pt',
  'unit:min:es',
  'unit:min:fr',
  'unit:min:it',
  'unit:min:pt',
  'unit:triangles:fr',
  'unit:segments:fr',
  'unit:KiB:de',
  'unit:KiB:es',
  'unit:KiB:hi',
  'unit:KiB:it',
  'unit:KiB:ja',
  'unit:KiB:pt',
  'unit:KiB:th',
  'unit:KiB:zh',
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

/** Repo paths of every `*.settings.ts` below a source folder, wherever a service keeps it. */
function settingsFilesUnder(folder: string): string[] {
  const root = path.join(REPO, folder);
  if (!existsSync(root)) {
    return [];
  }
  return readdirSync(root, { recursive: true, encoding: 'utf8' })
    .filter((file) => file.endsWith('.settings.ts'))
    .map((file) => `${folder}/${file.replaceAll('\\', '/')}`);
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

function lostNames(key: string, english: string, translated: string): string[] {
  return KEPT_AS_WRITTEN.filter(
    (name) =>
      english.includes(name) && !translated.includes(name) && !PLAIN_WORDS.has(`${key}:${name}`),
  );
}

function isDefinition(value: object): value is SourceSetting {
  return 'key' in value && 'description' in value && 'default' in value;
}

/** Every setting definition an export holds: a definition, a registry, or a record of them. */
function collectDefinitions(value: unknown, seen: Set<unknown>): SourceSetting[] {
  if (typeof value !== 'object' || value === null || seen.has(value)) {
    return [];
  }
  seen.add(value);
  if (isDefinition(value)) {
    const { key, group, unit, description } = value;
    return [{ key, group, unit: unit ?? '', description }];
  }
  return Object.values(value).flatMap((entry) => collectDefinitions(entry, seen));
}

async function runSettingsFile(file: string): Promise<SourceSetting[]> {
  const exported: unknown = await import(/* @vite-ignore */ path.join(REPO, file));
  const settings = collectDefinitions({ ...(exported as object) }, new Set());
  expect(settings.length, `${file} exports no setting`).toBeGreaterThan(0);
  return settings;
}

const DECLARED = new Map<string, SourceSetting[]>(
  await Promise.all(
    SCOPES.filter((row) => existsSync(path.join(APPS, row.service))).map(
      async (row) =>
        [row.scope, (await Promise.all((row.declared ?? []).map(runSettingsFile))).flat()] as const,
    ),
  ),
);

for (const { scope, service, files, prefixes = [] } of SCOPES) {
  // A frontend-only checkout has no sibling service to read and skips; a service that is there but lost its registry file fails.
  const present = existsSync(path.join(APPS, service));
  describe.skipIf(!present)(`registry setting text: ${scope}`, () => {
    const written = present ? readSettings(service, files) : [];
    const settings = [...written, ...(DECLARED.get(scope) ?? [])];

    it('serves every key once', () => {
      const keys = settings.map((setting) => setting.key);
      expect(keys.length).toBeGreaterThan(0);
      expect(keys.filter((key, index) => keys.indexOf(key) !== index)).toEqual([]);
    });

    it('reads every registered key once', () => {
      const source = files
        .map((file) => readFileSync(path.join(APPS, service, SETTINGS_DIR, file), 'utf8'))
        .join('\n');
      const inSource = [...source.matchAll(/\bkey:\s*'([^']+)'/gu)].map((match) => match[1]);
      expect(written.map((setting) => setting.key)).toEqual(inSource);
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
            lostNames(key, entry.description.en, entry.description[locale]),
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
        (key) =>
          [`${scope}.`, ...prefixes].some((prefix) => key.startsWith(prefix)) &&
          !registered.has(key),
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

  it('names every scope in the admin menu in every locale', () => {
    expect(Object.keys(REGISTRY_SETTING_SCOPE_TRANSLATIONS).sort()).toEqual(
      Object.keys(REGISTRY_SETTINGS_API_BASES).sort(),
    );
    for (const [scope, texts] of Object.entries(REGISTRY_SETTING_SCOPE_TRANSLATIONS)) {
      expect(missingLocales(texts), scope).toEqual([]);
      expect(copiedFromEnglish(texts, 'scope', scope)).toEqual([]);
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

  it.skipIf(!existsSync(path.join(APPS, 'claw-auth-service')))(
    'every service that ships a registry settings file has a guard row',
    () => {
      const found = [
        ...readdirSync(APPS).flatMap((name) => settingsFilesUnder(`apps/${name}/src/modules`)),
        // The watchdog keeps its registry beside the feature, not under src/modules.
        ...settingsFilesUnder('apps/claw-security-watchdog/src/evidence'),
        ...settingsFilesUnder('packages/shared-convert/src'),
        ...settingsFilesUnder('packages/shared-output-verify/src'),
      ];
      const guarded = SCOPES.flatMap((row) => [
        ...row.files.map((file) => `apps/${row.service}/${SETTINGS_DIR}/${file}`),
        ...(row.declared ?? []),
      ]);
      expect(found.sort()).toEqual([...guarded, ...JOINED_REGISTRIES].sort());
    },
  );
});
