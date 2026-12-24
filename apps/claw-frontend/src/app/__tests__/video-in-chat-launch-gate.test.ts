import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { afterEach, describe, expect, it, vi } from 'vitest';

import type * as VideoInChatConstants from '@/constants/video-in-chat-marketing.constants';
import {
  VIDEO_IN_CHAT_MARKETING_PATH,
  VIDEO_IN_CHAT_PUBLIC_PAGE_LAUNCHED,
  VIDEO_IN_CHAT_SLUG,
} from '@/constants/video-in-chat-marketing.constants';
import { SUPPORTED_LOCALES } from '@/lib/i18n/i18n.constants';
import {
  getIndexablePagesForLocale,
  getPageBySlug,
  isKnownPublicPath,
} from '@/utilities/content-registry.utility';
import { buildMarketingFooterData } from '@/utilities/marketing-footer-data.utility';

const IMPORT_TIMEOUT_MS = 30_000;
const NOT_FOUND = 'NEXT_NOT_FOUND';

vi.mock('next/navigation', () => ({
  notFound: (): never => {
    throw new Error('NEXT_NOT_FOUND');
  },
}));

const registered = (paths: readonly string[]): boolean =>
  paths.some((path) => path.endsWith(VIDEO_IN_CHAT_MARKETING_PATH));

const faqIds = async (): Promise<string[]> => {
  const { MARKETING_FAQ_CATEGORIES } = await import('@/constants/marketing-faq.constants');
  return MARKETING_FAQ_CATEGORIES.flatMap((category) => category.questions.map(({ id }) => id));
};

const lighthouseUrls = (): string[] =>
  (
    JSON.parse(readFileSync(resolve(__dirname, '../../../lighthouserc.json'), 'utf8')) as {
      ci: { collect: { url: string[] } };
    }
  ).ci.collect.url;

// Launched on 2026-12-24. The key stays as the one switch that takes every public line about video
// down together, so both sides of it are pinned here.
describe('Video in chat page launch gate (launched)', () => {
  afterEach(() => {
    vi.doUnmock('@/constants/video-in-chat-marketing.constants');
    vi.resetModules();
  });

  it('ships with the key on', () => {
    expect(VIDEO_IN_CHAT_PUBLIC_PAGE_LAUNCHED).toBe(true);
  });

  it('is in the registry and every locale list, so it reaches the sitemap, llms.txt and hreflang', () => {
    expect(getPageBySlug(VIDEO_IN_CHAT_SLUG)).toBeDefined();
    expect(isKnownPublicPath(VIDEO_IN_CHAT_MARKETING_PATH)).toBe(true);
    for (const { locale } of SUPPORTED_LOCALES) {
      expect(
        registered(getIndexablePagesForLocale(locale).map((page) => page.canonicalPath)),
        locale,
      ).toBe(true);
    }
  });

  it('is linked from the footer in every locale', () => {
    for (const { locale } of SUPPORTED_LOCALES) {
      const data = buildMarketingFooterData(locale);
      expect(
        registered([...data.explorePages, ...data.featurePages].map((p) => p.canonicalPath)),
        locale,
      ).toBe(true);
    }
  });

  it('asks the video cost question in the public FAQ and is audited by Lighthouse', async () => {
    expect(await faqIds()).toContain('video-cost');
    expect(lighthouseUrls().some((url) => url.endsWith(VIDEO_IN_CHAT_MARKETING_PATH))).toBe(true);
  });

  it(
    'disappears from the registry, the footer, the FAQ and its own route when the key is off',
    async () => {
      vi.resetModules();
      vi.doMock('@/constants/video-in-chat-marketing.constants', async (importOriginal) => ({
        ...(await importOriginal<typeof VideoInChatConstants>()),
        VIDEO_IN_CHAT_PUBLIC_PAGE_LAUNCHED: false,
      }));
      const registry = await import('@/utilities/content-registry.utility');
      const footer = await import('@/utilities/marketing-footer-data.utility');
      const { default: Page, generateMetadata } =
        await import('../(marketing)/features/video-in-chat/page');

      expect(registry.isKnownPublicPath(VIDEO_IN_CHAT_MARKETING_PATH)).toBe(false);
      expect(await faqIds()).not.toContain('video-cost');
      for (const { locale } of SUPPORTED_LOCALES) {
        const data = footer.buildMarketingFooterData(locale, false);
        expect(
          registered([...data.explorePages, ...data.featurePages].map((p) => p.canonicalPath)),
          locale,
        ).toBe(false);
      }
      await expect(Page()).rejects.toThrow(NOT_FOUND);
      expect(await generateMetadata()).toEqual({ robots: { index: false, follow: false } });
    },
    IMPORT_TIMEOUT_MS,
  );
});
