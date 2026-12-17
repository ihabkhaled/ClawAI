import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  DEEP_RESEARCH_MARKETING_PATH,
  DEEP_RESEARCH_SLUG,
  READING_THE_WEB_PATH,
  READING_THE_WEB_SLUG,
} from '@/constants/deep-research-marketing.constants';
import { SUPPORTED_LOCALES } from '@/lib/i18n/i18n.constants';

/**
 * The registry has two launch states for the Deep research page (the code key), and the "How we
 * read the web" page is published at once. Each state is loaded fresh, because the registry is
 * built once at import time from the key.
 */
async function loadRegistry(launched: boolean) {
  vi.resetModules();
  vi.doMock('@/constants/deep-research-marketing.constants', async (importOriginal) => ({
    ...(await importOriginal<Record<string, unknown>>()),
    DEEP_RESEARCH_PUBLIC_PAGE_LAUNCHED: launched,
  }));
  return import('@/utilities/content-registry.utility');
}

afterEach(() => {
  vi.doUnmock('@/constants/deep-research-marketing.constants');
  vi.resetModules();
});

describe('Deep research in the content registry', { timeout: 60_000 }, () => {
  it('is on in no discovery surface while not launched', async () => {
    const registry = await loadRegistry(false);

    for (const { locale } of SUPPORTED_LOCALES) {
      expect(
        registry.getIndexablePagesForLocale(locale).map((page) => page.slug),
        locale,
      ).not.toContain(DEEP_RESEARCH_SLUG);
      expect(registry.getPublishedPagesForLocale(locale).map((page) => page.slug)).not.toContain(
        DEEP_RESEARCH_SLUG,
      );
      expect(registry.getFeedPagesForLocale(locale).map((page) => page.slug)).not.toContain(
        DEEP_RESEARCH_SLUG,
      );
    }
    expect(registry.getLanguageAlternates(DEEP_RESEARCH_SLUG)).toEqual({});
    expect(registry.isKnownPublicPath(DEEP_RESEARCH_MARKETING_PATH)).toBe(false);
  });

  it('is in the sitemap, feeds, footer data and hreflang in all 13 locales once launched', async () => {
    const registry = await loadRegistry(true);

    for (const { locale } of SUPPORTED_LOCALES) {
      expect(
        registry.getIndexablePagesForLocale(locale).map((page) => page.slug),
        locale,
      ).toContain(DEEP_RESEARCH_SLUG);
      expect(registry.getPublishedPagesForLocale(locale).map((page) => page.slug)).toContain(
        DEEP_RESEARCH_SLUG,
      );
    }
    expect(Object.keys(registry.getLanguageAlternates(DEEP_RESEARCH_SLUG))).toHaveLength(13);
    expect(registry.isKnownPublicPath(DEEP_RESEARCH_MARKETING_PATH)).toBe(true);
  });

  it.each([false, true])(
    'publishes "How we read the web" at once (launch key %s)',
    async (launched) => {
      const registry = await loadRegistry(launched);

      for (const { locale } of SUPPORTED_LOCALES) {
        const entry = registry
          .getIndexablePagesForLocale(locale)
          .find((page) => page.slug === READING_THE_WEB_SLUG);
        expect(entry?.path, locale).toBe(READING_THE_WEB_PATH);
        expect(entry?.metadata.title.length, locale).toBeGreaterThan(20);
      }
      expect(Object.keys(registry.getLanguageAlternates(READING_THE_WEB_SLUG))).toHaveLength(13);
    },
  );
});
