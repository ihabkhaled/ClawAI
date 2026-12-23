import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { afterEach, describe, expect, it, vi } from 'vitest';

import type * as PlatformConnectionsConstants from '@/constants/platform-connections-marketing.constants';
import {
  PLATFORM_CONNECTIONS_MARKETING_PATH,
  PLATFORM_CONNECTIONS_PUBLIC_PAGE_LAUNCHED,
  PLATFORM_CONNECTIONS_SLUG,
} from '@/constants/platform-connections-marketing.constants';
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
  paths.some((path) => path.endsWith(PLATFORM_CONNECTIONS_MARKETING_PATH));

// Review K, H7: the page promises more than the code keeps until B1, H1, H5 and H6 are proven, so
// it ships dark. These run against the REAL key. Launching flips the key, this file's first test,
// the lists in content-registry.utility.test.ts and the Lighthouse URL in the same change.
describe('Platform connections page launch gate (ships dark)', () => {
  afterEach(() => {
    vi.doUnmock('@/constants/platform-connections-marketing.constants');
    vi.resetModules();
  });

  it('ships with the key off', () => {
    expect(PLATFORM_CONNECTIONS_PUBLIC_PAGE_LAUNCHED).toBe(false);
  });

  it('has no registry entry, so it is in no sitemap, llms.txt, feed or hreflang set', () => {
    expect(getPageBySlug(PLATFORM_CONNECTIONS_SLUG)).toBeUndefined();
    expect(isKnownPublicPath(PLATFORM_CONNECTIONS_MARKETING_PATH)).toBe(false);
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

  it('is not in the Lighthouse URL list while it answers 404', () => {
    const config = JSON.parse(
      readFileSync(resolve(__dirname, '../../../lighthouserc.json'), 'utf8'),
    ) as { ci: { collect: { url: string[] } } };
    expect(
      config.ci.collect.url.some((url) => url.endsWith(PLATFORM_CONNECTIONS_MARKETING_PATH)),
    ).toBe(false);
  });

  it(
    'answers 404 and carries no title or canonical',
    async () => {
      const { default: Page, generateMetadata } =
        await import('../(marketing)/features/platform-connections/page');
      await expect(Page()).rejects.toThrow(NOT_FOUND);
      expect(await generateMetadata()).toEqual({ robots: { index: false, follow: false } });
    },
    IMPORT_TIMEOUT_MS,
  );

  it(
    'joins the registry, every locale list and the footer the moment the key is on',
    async () => {
      vi.resetModules();
      vi.doMock('@/constants/platform-connections-marketing.constants', async (importOriginal) => ({
        ...(await importOriginal<typeof PlatformConnectionsConstants>()),
        PLATFORM_CONNECTIONS_PUBLIC_PAGE_LAUNCHED: true,
      }));
      const registry = await import('@/utilities/content-registry.utility');
      const footer = await import('@/utilities/marketing-footer-data.utility');

      expect(registry.isKnownPublicPath(PLATFORM_CONNECTIONS_MARKETING_PATH)).toBe(true);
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
