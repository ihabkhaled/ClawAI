import { describe, expect, it } from 'vitest';

import {
  DEEP_RESEARCH_MARKETING_CONTENT_BY_LOCALE,
  READING_THE_WEB_CONTENT_BY_LOCALE,
} from '@/constants/deep-research-marketing-content.constants';
import {
  DEEP_RESEARCH_SLUG,
  READING_THE_WEB_SLUG,
  RESEARCH_BOT_NAME,
} from '@/constants/deep-research-marketing.constants';
import { DEEP_RESEARCH_SEO_BY_LOCALE } from '@/constants/deep-research-seo.constants';
import { Locale } from '@/enums/locale.enum';

/**
 * The public Deep research page and "How we read the web" in all 13 locales: the same shape as
 * English, a real translation of every string (an English string under a localized URL is the
 * failure rule 66 names), and the claims that must never appear kept out (rule 66, PLAN 6.9).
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
const SUITES = [
  {
    name: 'deep research',
    byLocale: DEEP_RESEARCH_MARKETING_CONTENT_BY_LOCALE,
    slug: DEEP_RESEARCH_SLUG,
  },
  {
    name: 'reading the web',
    byLocale: READING_THE_WEB_CONTENT_BY_LOCALE,
    slug: READING_THE_WEB_SLUG,
  },
] as const;

/** Product identifiers that stay Latin in every language. */
const LATIN_IDENTIFIERS: ReadonlySet<string> = new Set([
  RESEARCH_BOT_NAME,
  'robots.txt',
  'Questions',
]);

/**
 * Never in public copy: provider and vendor names, competitor products, an "all platforms" claim,
 * a success rate or a percentage, a price or a number of runs (plan data, read live).
 */
const FORBIDDEN =
  /\b(serpent|serpapi|serper|mojeek|dataforseo|apify|brave|bing|yandex|naver|google|openai|chatgpt|claude|gemini|perplexity|copilot|deepseek|qwen|kimi|grok|youtube|facebook|instagram|tiktok|reddit|linkedin|pinterest|telegram|whatsapp)\b/iu;
const ALL_PLATFORMS: Readonly<Record<string, RegExp>> = {
  en: /all platforms|every platform|success rate/iu,
  de: /alle plattformen|jede plattform|erfolgsquote/iu,
  fr: /toutes les plateformes|taux de réussite/iu,
  es: /todas las plataformas|tasa de éxito/iu,
  it: /tutte le piattaforme|tasso di successo/iu,
  pt: /todas as plataformas|taxa de sucesso/iu,
  ru: /все платформы|всех платформ|процент успеха/iu,
  ar: /جميع المنصات|كل المنصات|معدل النجاح/u,
  fa: /همهٔ پلتفرم|همه پلتفرم|نرخ موفقیت/u,
  hi: /सभी प्लेटफ़ॉर्म|सफलता दर/u,
  ja: /すべてのプラットフォーム|成功率/u,
  th: /ทุกแพลตฟอร์ม|อัตราความสำเร็จ/u,
  zh: /所有平台|成功率/u,
};

describe.each(SUITES)('$name marketing content', ({ byLocale, slug }) => {
  const englishStrings = flatten(byLocale[Locale.EN]);

  it.each(NON_ENGLISH)('%s has exactly the English keys and list lengths', (locale) => {
    expect(Object.keys(flatten(byLocale[locale])).sort()).toEqual(
      Object.keys(englishStrings).sort(),
    );
  });

  it.each(NON_ENGLISH)('%s translates every string instead of copying English', (locale) => {
    const same = Object.entries(flatten(byLocale[locale]))
      .filter(([key, value]) => value === englishStrings[key] && !LATIN_IDENTIFIERS.has(value))
      .map(([key]) => key);
    expect(same).toEqual([]);
  });

  it.each(LOCALES)(
    '%s names no vendor, competitor or platform and makes no coverage claim',
    (locale) => {
      const all = Object.values(flatten(byLocale[locale])).join(' ');
      expect(all, locale).not.toMatch(FORBIDDEN);
      expect(all, locale).not.toMatch(ALL_PLATFORMS[locale] ?? ALL_PLATFORMS['en']!);
      expect(all, locale).not.toMatch(/[%％$€£]/u);
    },
  );

  it.each(LOCALES)('%s has its own SEO title, description and keywords', (locale) => {
    const seo = DEEP_RESEARCH_SEO_BY_LOCALE[locale][slug];
    expect(seo?.title.length, locale).toBeGreaterThan(20);
    expect(seo?.description.length, locale).toBeGreaterThan(40);
    expect(seo?.keywords.length, locale).toBeGreaterThanOrEqual(3);
  });

  it('gives every locale distinct SEO copy', () => {
    const copies = LOCALES.map((locale) => DEEP_RESEARCH_SEO_BY_LOCALE[locale][slug]);
    expect(new Set(copies.map((copy) => copy?.title)).size).toBe(LOCALES.length);
    expect(new Set(copies.map((copy) => copy?.description)).size).toBe(LOCALES.length);
  });
});

describe('deep research page: honest copy', () => {
  it.each(LOCALES)(
    '%s writes no digit: allowances and prices are plan data, not copy',
    (locale) => {
      const content = DEEP_RESEARCH_MARKETING_CONTENT_BY_LOCALE[locale];
      const { plansJobs, plansOverage, ...copy } = content;
      expect(plansJobs).toContain('{count}');
      expect(plansOverage).toContain('{price}');
      expect(Object.values(flatten(copy)).join(' '), locale).not.toMatch(/[0-9０-９]/u);
      expect(plansJobs.replace('{count}', ''), locale).not.toMatch(/[0-9]/u);
      expect(plansOverage.replace('{price}', ''), locale).not.toMatch(/[0-9]/u);
    },
  );

  it.each(LOCALES)('%s labels the outline as an example, not a real report', (locale) => {
    const content = DEEP_RESEARCH_MARKETING_CONTENT_BY_LOCALE[locale];
    expect(content.anatomyLabel.length, locale).toBeGreaterThan(10);
    expect(content.anatomy.length, locale).toBe(4);
  });

  it.each(LOCALES)('%s carries the four claims the page must state', (locale) => {
    const content = DEEP_RESEARCH_MARKETING_CONTENT_BY_LOCALE[locale];
    expect(content.gets, locale).toHaveLength(6);
    expect(content.sources, locale).toHaveLength(4);
    expect(content.honest, locale).toHaveLength(3);
    expect(content.faq, locale).toHaveLength(6);
    // The scope line names what it cannot open; the sources note repeats it.
    expect(content.scopeNote.length, locale).toBeGreaterThan(40);
    expect(content.sourcesNote.length, locale).toBeGreaterThan(40);
  });
});

describe('how we read the web: facts', () => {
  it.each(LOCALES)('%s has a removal section that says what to send and what happens', (locale) => {
    const removal = READING_THE_WEB_CONTENT_BY_LOCALE[locale].sections[4];
    expect(removal?.title.length, locale).toBeGreaterThan(3);
    expect(removal?.body.length, locale).toBeGreaterThan(100);
    // The subject the mail link carries is English, so every language names it the same way.
    expect(removal?.body, locale).toContain('Removal request');
  });

  it.each(LOCALES)('%s names the reader and robots.txt, and has five sections', (locale) => {
    const content = READING_THE_WEB_CONTENT_BY_LOCALE[locale];
    const all = Object.values(flatten(content)).join(' ');
    expect(content.sections, locale).toHaveLength(5);
    expect(all, locale).toContain(RESEARCH_BOT_NAME);
    expect(all, locale).toContain('robots.txt');
  });

  it.each(LOCALES)(
    '%s says some visits do not carry the reader’s name (browser-like routes)',
    (locale) => {
      // The first section names the reader; it must also say, plainly, that not every visit carries
      // the name, and that the robots.txt check comes first either way (fetch.service.ts).
      const who = READING_THE_WEB_CONTENT_BY_LOCALE[locale].sections[0]?.body ?? '';
      expect(who, locale).toContain(RESEARCH_BOT_NAME);
      expect(who.split('robots.txt').length - 1, locale).toBeGreaterThanOrEqual(2);
    },
  );

  it.each(LOCALES)('%s writes no address: the page shows the company contact address', (locale) => {
    const all = Object.values(flatten(READING_THE_WEB_CONTENT_BY_LOCALE[locale])).join(' ');
    expect(all, locale).not.toMatch(/@/u);
  });
});
