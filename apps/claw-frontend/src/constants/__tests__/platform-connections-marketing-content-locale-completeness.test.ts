import { describe, expect, it } from 'vitest';

import { PLATFORM_CONNECTIONS_MARKETING_CONTENT_BY_LOCALE } from '@/constants/platform-connections-marketing-content.constants';
import { PLATFORM_CONNECTIONS_SLUG } from '@/constants/platform-connections-marketing.constants';
import { PLATFORM_CONNECTIONS_SEO_BY_LOCALE } from '@/constants/platform-connections-seo.constants';
import { Locale } from '@/enums/locale.enum';

/**
 * The public platform-connections page in all 13 locales: the same shape as English, a real
 * translation of every string (an English string under a localized URL is the failure rule 66
 * names), and the claims it must never make kept out (ADR-324: no platform is named until it is
 * proven, no count of platforms, no plan number, no price).
 */
function flatten(
  value: unknown,
  prefix = '',
  result: Record<string, string> = {},
): Record<string, string> {
  if (typeof value === 'string') {
    result[prefix] = value;
    return result;
  }
  if (typeof value !== 'object' || value === null) {
    return result;
  }
  for (const [key, child] of Object.entries(value)) {
    flatten(child, prefix === '' ? key : `${prefix}.${key}`, result);
  }
  return result;
}

const LOCALES = Object.values(Locale);
const NON_ENGLISH = LOCALES.filter((locale) => locale !== Locale.EN);
const englishStrings = flatten(PLATFORM_CONNECTIONS_MARKETING_CONTENT_BY_LOCALE[Locale.EN]);

/** Names of platforms (and rival assistants) the page must never write while none is proven. */
const NAMED_PRODUCTS =
  /\b(github|gitlab|google|gmail|slack|notion|jira|atlassian|confluence|microsoft|outlook|linear|asana|dropbox|salesforce|stripe|chatgpt|claude|gemini|copilot)\b/iu;
/** A count or a plan number: "100+", "50 platforms", a price (a lone digit such as "1回" is wording). */
const NUMBER_CLAIM = /\d{2,}|\d\s?\+/u;

describe('platform connections marketing content', () => {
  it.each(NON_ENGLISH)('%s has exactly the English keys and list lengths', (locale) => {
    const localized = flatten(PLATFORM_CONNECTIONS_MARKETING_CONTENT_BY_LOCALE[locale]);
    expect(Object.keys(localized).sort()).toEqual(Object.keys(englishStrings).sort());
  });

  it.each(NON_ENGLISH)('%s translates every string instead of copying English', (locale) => {
    const localized = flatten(PLATFORM_CONNECTIONS_MARKETING_CONTENT_BY_LOCALE[locale]);
    const copied = Object.entries(localized)
      .filter(([key, value]) => value === englishStrings[key])
      .map(([key]) => key);
    expect(copied).toEqual([]);
  });

  it.each(LOCALES)('%s keeps the brand and names no platform and no number', (locale) => {
    const content = PLATFORM_CONNECTIONS_MARKETING_CONTENT_BY_LOCALE[locale];
    const all = Object.values(flatten(content)).join(' ');

    expect(all, locale).toContain('ClawAI');
    expect(all, locale).not.toMatch(NAMED_PRODUCTS);
    expect(all, locale).not.toMatch(NUMBER_CLAIM);
    expect(all, locale).not.toMatch(/[$€£]/u);
    expect(content.faq.length, locale).toBe(6);
  });

  it.each(LOCALES)('%s has its own SEO title, description and keywords', (locale) => {
    const seo = PLATFORM_CONNECTIONS_SEO_BY_LOCALE[locale][PLATFORM_CONNECTIONS_SLUG];
    expect(seo?.title, locale).toContain('ClawAI');
    expect(seo?.description.length, locale).toBeGreaterThan(50);
    expect(seo?.keywords.length, locale).toBeGreaterThanOrEqual(3);
    expect(`${seo?.title} ${seo?.description}`, locale).not.toMatch(NAMED_PRODUCTS);
  });

  it('gives every locale distinct SEO copy', () => {
    const copies = LOCALES.map(
      (locale) => PLATFORM_CONNECTIONS_SEO_BY_LOCALE[locale][PLATFORM_CONNECTIONS_SLUG],
    );
    expect(new Set(copies.map((copy) => copy?.title)).size).toBe(LOCALES.length);
    expect(new Set(copies.map((copy) => copy?.description)).size).toBe(LOCALES.length);
  });
});
