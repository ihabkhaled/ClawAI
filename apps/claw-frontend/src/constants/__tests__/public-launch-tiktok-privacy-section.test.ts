import { describe, expect, it } from 'vitest';

import {
  HIGHLIGHT_TIKTOK_PRIVACY_URL,
  HIGHLIGHT_TIKTOK_TERMS_URL,
} from '@/constants/highlight-tiktok.constants';
import { PUBLIC_LAUNCH_CONTENT_BY_LOCALE } from '@/constants/public-launch-content.constants';
import { Locale } from '@/enums/locale.enum';
import { PublicLaunchPageSlug } from '@/enums/public-launch-page-slug.enum';
import type { PublicLaunchSection } from '@/types/public-launch-content.types';

function tiktokSection(locale: Locale): PublicLaunchSection {
  const section = PUBLIC_LAUNCH_CONTENT_BY_LOCALE[locale][
    PublicLaunchPageSlug.PRIVACY
  ].sections.find((candidate) => candidate.id === 'tiktok');
  if (section === undefined) {
    throw new Error(`${locale}: the privacy page has no tiktok section`);
  }
  return section;
}

describe('the TikTok section of the public privacy page', () => {
  it('is in every language with four items, both permissions, the 7-day limit and both links', () => {
    for (const locale of Object.values(Locale)) {
      const section = tiktokSection(locale);
      const text = JSON.stringify(section);
      expect(section.items, locale).toHaveLength(4);
      expect(text, locale).toContain('user.info.basic');
      expect(text, locale).toContain('video.publish');
      expect(text, locale).toMatch(/7/);
      expect((section.links ?? []).map((link) => link.href)).toEqual([
        HIGHLIGHT_TIKTOK_TERMS_URL,
        HIGHLIGHT_TIKTOK_PRIVACY_URL,
      ]);
    }
  });

  it('is translated: no other language reuses the English sentences', () => {
    const english = tiktokSection(Locale.EN);
    for (const locale of Object.values(Locale).filter((value) => value !== Locale.EN)) {
      const section = tiktokSection(locale);
      expect(section.body, locale).not.toBe(english.body);
      for (const [index, item] of (section.items ?? []).entries()) {
        expect(item.text, `${locale}:${item.label}`).not.toBe(english.items?.[index]?.text);
      }
    }
  });
});
