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

// The page promises a feature users cannot reach yet, so it ships dark. These run against the REAL key.
// Launching flips the key, this file's first test, the lists in content-registry.utility.test.ts and the
// Lighthouse URL in the same change.
describe('Video in chat page launch gate (ships dark)', () => {
  afterEach(() => {
    vi.doUnmock('@/constants/video-in-chat-marketing.constants');
    vi.resetModules();
  });

  it('ships with the key off', () => {
    expect(VIDEO_IN_CHAT_PUBLIC_PAGE_LAUNCHED).toBe(false);
  });

  it('has no registry entry, so it is in no sitemap, llms.txt, feed or hreflang set', () => {
    expect(getPageBySlug(VIDEO_IN_CHAT_SLUG)).toBeUndefined();
    expect(isKnownPublicPath(VIDEO_IN_CHAT_MARKETING_PATH)).toBe(false);
    for (const { locale } of SUPPORTED_LOCALES) {
      expect(
        registered(getIndexablePagesForLocale(locale).map((page) => page.canonicalPath)),
        locale,
      ).toBe(false);
    }
  });

  it('is not linked from the footer in any locale', () => {
    for (const { locale } of SUPPORTED_LOCALES) {
      for (const live of [false, true]) {
        const data = buildMarketingFooterData(locale, live);
        const linked = [...data.explorePages, ...data.featurePages].map(
          (page) => page.canonicalPath,
        );
        expect(registered(linked), locale).toBe(false);
      }
    }
  });

  it('asks no video question in the public FAQ while dark', async () => {
    const { MARKETING_FAQ_CATEGORIES } = await import('@/constants/marketing-faq.constants');
    const ids = MARKETING_FAQ_CATEGORIES.flatMap((category) =>
      category.questions.map((question) => question.id),
    );
    expect(ids).not.toContain('video-cost');
  });

  it('is not in the Lighthouse URL list while it answers 404', () => {
    const config = JSON.parse(
      readFileSync(resolve(__dirname, '../../../lighthouserc.json'), 'utf8'),
    ) as { ci: { collect: { url: string[] } } };
    expect(config.ci.collect.url.some((url) => url.endsWith(VIDEO_IN_CHAT_MARKETING_PATH))).toBe(
      false,
    );
  });

  it(
    'answers 404 and carries no title or canonical',
    async () => {
      const { default: Page, generateMetadata } =
        await import('../(marketing)/features/video-in-chat/page');
      await expect(Page()).rejects.toThrow(NOT_FOUND);
      expect(await generateMetadata()).toEqual({ robots: { index: false, follow: false } });
    },
    IMPORT_TIMEOUT_MS,
  );

  it(
    'joins the registry, every locale list and the footer the moment the key is on',
    async () => {
      vi.resetModules();
      vi.doMock('@/constants/video-in-chat-marketing.constants', async (importOriginal) => ({
        ...(await importOriginal<typeof VideoInChatConstants>()),
        VIDEO_IN_CHAT_PUBLIC_PAGE_LAUNCHED: true,
      }));
      const registry = await import('@/utilities/content-registry.utility');
      const footer = await import('@/utilities/marketing-footer-data.utility');

      expect(registry.isKnownPublicPath(VIDEO_IN_CHAT_MARKETING_PATH)).toBe(true);
      const { MARKETING_FAQ_CATEGORIES } = await import('@/constants/marketing-faq.constants');
      const plans = MARKETING_FAQ_CATEGORIES.find((c) => c.id === 'plans-and-billing');
      expect(plans?.questions.map((question) => question.id)).toContain('video-cost');
      for (const { locale } of SUPPORTED_LOCALES) {
        expect(
          registered(registry.getIndexablePagesForLocale(locale).map((p) => p.canonicalPath)),
          locale,
        ).toBe(true);
        const data = footer.buildMarketingFooterData(locale);
        expect(
          registered([...data.explorePages, ...data.featurePages].map((p) => p.canonicalPath)),
          locale,
        ).toBe(true);
      }
    },
    IMPORT_TIMEOUT_MS,
  );
});
