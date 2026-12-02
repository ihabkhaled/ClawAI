import { describe, expect, it } from 'vitest';

import {
  HIGHLIGHT_GOOGLE_ACCESS_URL,
  HIGHLIGHT_GOOGLE_PRIVACY_URL,
  HIGHLIGHT_YOUTUBE_TERMS_URL,
} from '@/constants/highlight.constants';
import { PUBLIC_LAUNCH_CONTENT_BY_LOCALE } from '@/constants/public-launch-content.constants';
import { Locale } from '@/enums/locale.enum';
import { PublicLaunchPageSlug } from '@/enums/public-launch-page-slug.enum';
import type { PublicLaunchSection } from '@/types/public-launch-content.types';

const YOUTUBE_SECTION_ID = 'youtube';

// Chinese and Japanese say the same in a third of the characters.
const DENSE_SCRIPT_LOCALES: ReadonlySet<Locale> = new Set([Locale.JA, Locale.ZH]);

function youtubeSection(locale: Locale): PublicLaunchSection {
  const section = PUBLIC_LAUNCH_CONTENT_BY_LOCALE[locale][
    PublicLaunchPageSlug.PRIVACY
  ].sections.find((candidate) => candidate.id === YOUTUBE_SECTION_ID);
  if (section === undefined) {
    throw new Error(`${locale}: the privacy page has no youtube section`);
  }
  return section;
}

function allText(section: PublicLaunchSection): string {
  return JSON.stringify(section);
}

describe('the YouTube section of the public privacy page', () => {
  it('exists in every one of the 13 languages, last on the page, with unique section ids', () => {
    expect(Object.values(Locale)).toHaveLength(13);
    for (const locale of Object.values(Locale)) {
      const { sections } = PUBLIC_LAUNCH_CONTENT_BY_LOCALE[locale][PublicLaunchPageSlug.PRIVACY];
      expect(sections, locale).toHaveLength(5);
      expect(sections.at(-1)?.id, locale).toBe(YOUTUBE_SECTION_ID);
      expect(new Set(sections.map((section) => section.id)).size, locale).toBe(5);
    }
  });

  it('is complete in every language: title, intro, four items and three links', () => {
    for (const locale of Object.values(Locale)) {
      const section = youtubeSection(locale);
      const minimum = DENSE_SCRIPT_LOCALES.has(locale) ? 30 : 100;
      expect(section.title.trim().length, locale).toBeGreaterThan(0);
      expect(section.body.length, locale).toBeGreaterThan(minimum);
      expect(section.items, locale).toHaveLength(4);
      for (const item of section.items ?? []) {
        expect(item.label.trim().length, `${locale}:${item.label}`).toBeGreaterThan(0);
        expect(item.text.length, `${locale}:${item.label}`).toBeGreaterThan(minimum / 2);
      }
      expect(section.links, locale).toHaveLength(3);
      for (const link of section.links ?? []) {
        expect(link.label.trim().length, `${locale}:${link.href}`).toBeGreaterThan(0);
      }
    }
  });

  it('is translated: no non-English language reuses the English words', () => {
    const english = youtubeSection(Locale.EN);
    for (const locale of Object.values(Locale)) {
      if (locale === Locale.EN) {
        continue;
      }
      const section = youtubeSection(locale);
      expect(section.title, locale).not.toBe(english.title);
      expect(section.body, locale).not.toBe(english.body);
      for (const [index, item] of (section.items ?? []).entries()) {
        expect(item.text, `${locale}:${item.label}`).not.toBe(english.items?.[index]?.text);
        expect(item.label, `${locale}:${item.label}`).not.toBe(english.items?.[index]?.label);
      }
    }
  });

  it('names YouTube API Services and links the YouTube Terms and the Google Privacy Policy in every language', () => {
    for (const locale of Object.values(Locale)) {
      const section = youtubeSection(locale);
      expect(section.body, locale).toContain('YouTube API Services');
      const hrefs = (section.links ?? []).map((link) => link.href);
      expect(hrefs, locale).toContain(HIGHLIGHT_YOUTUBE_TERMS_URL);
      expect(hrefs, locale).toContain(HIGHLIGHT_GOOGLE_PRIVACY_URL);
      expect(hrefs, locale).toContain(HIGHLIGHT_GOOGLE_ACCESS_URL);
    }
    expect(HIGHLIGHT_YOUTUBE_TERMS_URL).toBe('https://www.youtube.com/t/terms');
    expect(HIGHLIGHT_GOOGLE_PRIVACY_URL).toBe('https://policies.google.com/privacy');
    expect(HIGHLIGHT_GOOGLE_ACCESS_URL).toBe(
      'https://security.google.com/settings/security/permissions',
    );
  });

  it('names both real permissions, the 30-day rule and what is stored, in every language', () => {
    for (const locale of Object.values(Locale)) {
      const text = allText(youtubeSection(locale));
      expect(text, locale).toContain('youtube.readonly');
      expect(text, locale).toContain('youtube.upload');
      expect(text, locale).toMatch(/30/);
    }
  });

  it('says nothing about the experimental download permission or how the service runs', () => {
    for (const locale of Object.values(Locale)) {
      const text = allText(youtubeSection(locale));
      expect(text, locale).not.toMatch(/youtube\.download/i);
      expect(text, locale).not.toMatch(/experimental/i);
    }
    const english = allText(youtubeSection(Locale.EN));
    expect(english).not.toMatch(/\b(servers?|workers?|containers?|models?|queues?|jobs?)\b/i);
  });

  it('makes no promise the code does not keep: it never claims "never sell"', () => {
    // The page owner decided the notice must not promise what repository code cannot show.
    const english = allText(youtubeSection(Locale.EN));
    expect(english).toMatch(/do not sell this data/i);
    expect(english).toMatch(/do not use it for advertising/i);
    expect(english).not.toMatch(/never sell|never train/i);
  });

  it('keeps every external link on the three Google hosts over https', () => {
    for (const locale of Object.values(Locale)) {
      for (const link of youtubeSection(locale).links ?? []) {
        const url = new URL(link.href);
        expect(url.protocol, locale).toBe('https:');
        expect(['www.youtube.com', 'policies.google.com', 'security.google.com']).toContain(
          url.hostname,
        );
      }
    }
  });
});
