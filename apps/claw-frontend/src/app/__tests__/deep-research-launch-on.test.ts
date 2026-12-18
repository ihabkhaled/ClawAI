import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  DEEP_RESEARCH_MARKETING_PATH,
  DEEP_RESEARCH_PUBLIC_PAGE_LAUNCHED,
} from '@/constants/deep-research-marketing.constants';
import { SUPPORTED_LOCALES } from '@/lib/i18n/i18n.constants';
import {
  getIndexablePagesForLocale,
  isKnownPublicPath,
} from '@/utilities/content-registry.utility';
import { buildMarketingFooterData } from '@/utilities/marketing-footer-data.utility';

const IMPORT_TIMEOUT_MS = 30_000;

// Launched 2026-12-18: the code key is on, so the page joins the sitemap, llms.txt, the footer and
// the registry. These run against the REAL key (no mock). The page itself still needs the live
// catalogue key (`deep_research.public`); the route answers 404 without it.
describe('Deep research page now the launch key is on', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    delete process.env['SITE_URL'];
  });

  it('ships with the key on', () => {
    expect(DEEP_RESEARCH_PUBLIC_PAGE_LAUNCHED).toBe(true);
  });

  it('is in every locale sitemap list and is a known public path', () => {
    for (const { locale } of SUPPORTED_LOCALES) {
      const paths = getIndexablePagesForLocale(locale).map((page) => page.canonicalPath);
      expect(
        paths.some((path) => path.endsWith(DEEP_RESEARCH_MARKETING_PATH)),
        locale,
      ).toBe(true);
    }
    expect(isKnownPublicPath(DEEP_RESEARCH_MARKETING_PATH)).toBe(true);
  });

  it('is not linked from the footer while the live catalogue key is off', () => {
    for (const { locale } of SUPPORTED_LOCALES) {
      const data = buildMarketingFooterData(locale);
      const linked = [...data.explorePages, ...data.featurePages].map((page) => page.canonicalPath);
      expect(
        linked.some((path) => path.endsWith(DEEP_RESEARCH_MARKETING_PATH)),
        locale,
      ).toBe(false);
    }
  });

  it('is linked from the footer in every locale when the live key is on too', () => {
    for (const { locale } of SUPPORTED_LOCALES) {
      const data = buildMarketingFooterData(locale, true);
      const linked = [...data.explorePages, ...data.featurePages].map((page) => page.canonicalPath);
      expect(
        linked.some((path) => path.endsWith(DEEP_RESEARCH_MARKETING_PATH)),
        locale,
      ).toBe(true);
    }
  });

  it(
    'is named in llms.txt',
    async () => {
      vi.stubEnv('NODE_ENV', 'production');
      process.env['SITE_URL'] = 'https://claw.example';
      const { GET } = await import('../llms.txt/route');
      const body = await GET().text();
      expect(body).toContain(DEEP_RESEARCH_MARKETING_PATH);
    },
    IMPORT_TIMEOUT_MS,
  );
});
