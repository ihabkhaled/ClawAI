import { DEEP_RESEARCH_MARKETING_PATH } from '@/constants/deep-research-marketing.constants';
import {
  MARKETING_FOOTER_COMPANY_LINKS,
  MARKETING_FOOTER_EXPLORE_PATHS,
  MARKETING_FOOTER_FEATURE_PATHS,
} from '@/constants/marketing-footer.constants';
import type { Locale } from '@/enums/locale.enum';
import type { MarketingFooterProps } from '@/types/marketing.types';

import { getPublishedPagesForLocale } from './content-registry.utility';
import { buildComparisonRailItems, getComparisonContent } from './public-comparison.utility';

/**
 * The footer's registry-derived links, resolved once on the server.
 *
 * Lives here rather than in the footer component because the footer is
 * 'use client' (it needs useTranslation), and reading the content registry
 * from there pulled every marketing cluster's long-form prose — 13 languages
 * of it — into the shared client chunk. Nothing about the rendered footer
 * changed; only where the data is computed.
 *
 * NOT exported from the `@/utilities` barrel on purpose: that barrel is
 * imported by client components, and re-exporting this would put the registry
 * straight back into their graph.
 *
 * `deepResearchLive` is the LIVE launch key (the plan catalogue carries the Deep research fields). The registry
 * lists the page as soon as the code key is on, but the route answers 404 until the live key is on too, so the
 * footer links it only when both are: a footer link is never a 404.
 */
export function buildMarketingFooterData(
  locale: Locale,
  deepResearchLive = false,
): MarketingFooterProps {
  const comparisonContent = getComparisonContent(locale);
  const publishedPages = getPublishedPagesForLocale(locale).filter(
    (page) => deepResearchLive || page.canonicalPath !== DEEP_RESEARCH_MARKETING_PATH,
  );
  const publishedPaths = new Set(publishedPages.map((page) => page.canonicalPath));
  return {
    explorePages: publishedPages
      .filter((page) => MARKETING_FOOTER_EXPLORE_PATHS.has(page.canonicalPath))
      .map((page) => ({ slug: page.slug, canonicalPath: page.canonicalPath, title: page.title })),
    // Company & legal: ordered by the footer constant, PUBLISHED paths only.
    companyLinks: MARKETING_FOOTER_COMPANY_LINKS.filter((link) =>
      publishedPaths.has(link.path),
    ).map((link) => ({ canonicalPath: link.path, labelKey: link.labelKey })),
    // Ordered by the footer constant, not the registry, and silently dropping
    // any path that is not PUBLISHED — a footer link is never a 404.
    featurePages: MARKETING_FOOTER_FEATURE_PATHS.flatMap((path) =>
      publishedPages
        .filter((page) => page.canonicalPath === path)
        .map((page) => ({ slug: page.slug, canonicalPath: page.canonicalPath, title: page.title })),
    ),
    // Comparison pages get their own column rather than joining Explore. Every
    // one of them then carries a site-wide inbound link — the thing that
    // decides whether a new page is crawled in days or months — without
    // turning one footer column into a nineteen-item list.
    comparisons: buildComparisonRailItems(comparisonContent, locale).map((item) => ({
      rival: item.rival,
      path: item.path,
      summary: item.summary,
    })),
    comparisonsHeading: comparisonContent.hub.eyebrow,
  };
}
