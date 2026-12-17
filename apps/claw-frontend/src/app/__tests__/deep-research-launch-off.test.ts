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

// While the launch key is off the Deep research page must be reachable by nobody who does not
// already know the address: no footer link, no sitemap or llms.txt line, no registry entry. These
// run against the REAL key (no mock), so flipping it without the rest makes them fail on purpose.
describe('Deep research page while the launch key is off', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    delete process.env['SITE_URL'];
  });

  it('ships with the key off', () => {
    expect(DEEP_RESEARCH_PUBLIC_PAGE_LAUNCHED).toBe(false);
  });

  it('is in no locale sitemap list and is not a known public path', () => {
    for (const { locale } of SUPPORTED_LOCALES) {
      const paths = getIndexablePagesForLocale(locale).map((page) => page.canonicalPath);
      expect(
        paths.some((path) => path.endsWith(DEEP_RESEARCH_MARKETING_PATH)),
        locale,
      ).toBe(false);
    }
    expect(isKnownPublicPath(DEEP_RESEARCH_MARKETING_PATH)).toBe(false);
  });

  it('is linked from no footer in any locale', () => {
    for (const { locale } of SUPPORTED_LOCALES) {
      const data = buildMarketingFooterData(locale);
      const linked = [...data.explorePages, ...data.featurePages].map((page) => page.canonicalPath);
      expect(
        linked.some((path) => path.endsWith(DEEP_RESEARCH_MARKETING_PATH)),
        locale,
      ).toBe(false);
    }
  });

  it('is linked from no footer even when the live key is on while the code key is off', () => {
    for (const { locale } of SUPPORTED_LOCALES) {
      const data = buildMarketingFooterData(locale, true);
      const linked = [...data.explorePages, ...data.featurePages].map((page) => page.canonicalPath);
      expect(
        linked.some((path) => path.endsWith(DEEP_RESEARCH_MARKETING_PATH)),
        locale,
      ).toBe(false);
    }
  });

  it(
    'is not named in llms.txt',
    async () => {
      vi.stubEnv('NODE_ENV', 'production');
      process.env['SITE_URL'] = 'https://claw.example';
      const { GET } = await import('../llms.txt/route');
      const body = await GET().text();
      expect(body).not.toContain(DEEP_RESEARCH_MARKETING_PATH);
      expect(body).not.toContain('deep-research');
    },
    IMPORT_TIMEOUT_MS,
  );
});
