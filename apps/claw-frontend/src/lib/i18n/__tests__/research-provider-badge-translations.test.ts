import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

import {
  RESEARCH_PROVIDER_KIND_BRANDS,
  RESEARCH_PROVIDER_KIND_TEXT_KEYS,
  RESEARCH_PROVIDER_STATUS_TEXT_KEYS,
  RESEARCH_VENDOR_DISPLAY_NAMES,
} from '@/constants/research-provider-template.constants';
import { Locale } from '@/enums/locale.enum';
import { ResearchProviderStatus } from '@/enums/research-provider-status.enum';
import { RESEARCH_PROVIDER_TEMPLATE_TRANSLATIONS } from '@/lib/i18n/locales/research-provider-template-translations';

const SERVICE = resolve(__dirname, '../../../../../claw-research-service/src');
const enumValues = (file: string): string[] =>
  [...readFileSync(resolve(SERVICE, file), 'utf8').matchAll(/=\s*'([A-Z_]+)'/gu)].map(
    (match) => match[1] as string,
  );

const LOCALES = Object.values(Locale);

describe('provider kind, status and vendor words', () => {
  it('every provider kind the server has is a product name or has a text in all 13 languages', () => {
    const kinds = enumValues('common/enums/search-provider-kind.enum.ts');
    expect(kinds.length).toBeGreaterThan(5);
    expect(LOCALES).toHaveLength(13);
    for (const kind of kinds) {
      if (RESEARCH_PROVIDER_KIND_BRANDS[kind] !== undefined) {
        expect(RESEARCH_PROVIDER_KIND_BRANDS[kind], kind).not.toBe(kind);
        continue;
      }
      expect(RESEARCH_PROVIDER_KIND_TEXT_KEYS[kind], kind).toBeDefined();
      for (const locale of LOCALES) {
        const text = RESEARCH_PROVIDER_TEMPLATE_TRANSLATIONS[locale].kindNames[kind];
        expect(text, `${kind} ${locale}`).toBeTruthy();
        expect(text, `${kind} ${locale}`).not.toBe(kind);
      }
    }
  });

  it('every provider status (server and screen) is mapped and has a text in all 13 languages', () => {
    const statuses = [
      ...new Set([
        ...enumValues('common/enums/search-provider-status.enum.ts'),
        ...Object.values(ResearchProviderStatus),
      ]),
    ];
    for (const status of statuses) {
      expect(RESEARCH_PROVIDER_STATUS_TEXT_KEYS[status], status).toBeDefined();
      for (const locale of LOCALES) {
        const text = RESEARCH_PROVIDER_TEMPLATE_TRANSLATIONS[locale].statusNames[status];
        expect(text, `${status} ${locale}`).toBeTruthy();
        expect(text, `${status} ${locale}`).not.toBe(status);
      }
    }
  });

  it('a status or kind word is translated, not copied from English, where it is a plain word', () => {
    const english = RESEARCH_PROVIDER_TEMPLATE_TRANSLATIONS[Locale.EN];
    for (const locale of LOCALES.filter((candidate) => candidate !== Locale.EN)) {
      const text = RESEARCH_PROVIDER_TEMPLATE_TRANSLATIONS[locale];
      expect(text.statusNames['ACTIVE'], locale).not.toBe(english.statusNames['ACTIVE']);
      expect(text.kindNames['GENERIC_HTTP'], locale).not.toBe(english.kindNames['GENERIC_HTTP']);
      expect(text.vendorCustom, locale).not.toBe(english.vendorCustom);
    }
  });

  it('every vendor a template is seeded with has a display name or the custom word', () => {
    const seed = readFileSync(
      resolve(SERVICE, 'modules/search/seeds/search-provider-template.seed.ts'),
      'utf8',
    );
    const vendors = new Set([...seed.matchAll(/vendor:\s*'([a-z0-9-]+)'/gu)].map((m) => m[1]));
    expect(vendors.size).toBeGreaterThan(3);
    for (const vendor of vendors) {
      expect(
        vendor === 'custom' || RESEARCH_VENDOR_DISPLAY_NAMES[vendor as string],
        vendor,
      ).toBeTruthy();
    }
  });
});
