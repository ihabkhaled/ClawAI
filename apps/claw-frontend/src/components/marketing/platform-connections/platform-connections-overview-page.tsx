import { headers } from 'next/headers';
import Link from 'next/link';

import { ComparisonFaq } from '@/components/marketing/compare/comparison-faq';
import { ComparisonSection } from '@/components/marketing/compare/comparison-section';
import { LiveIntelligenceItemList } from '@/components/marketing/live-intelligence/live-intelligence-item-list';
import { EditorialPageShell } from '@/components/marketing/shared/editorial-page-shell';
import { EditorialSectionNav } from '@/components/marketing/shared/editorial-section-nav';
import { LOCALE_REQUEST_HEADER } from '@/constants/locale-routing.constants';
import {
  PLATFORM_CONNECTIONS_MARKETING_PATH,
  PLATFORM_CONNECTIONS_PORTAL_PATH,
  PLATFORM_CONNECTIONS_SECTION_IDS,
  PLATFORM_CONNECTIONS_SIGN_UP_PATH,
  PLATFORM_CONNECTIONS_SLUG,
} from '@/constants/platform-connections-marketing.constants';
import { DEFAULT_LOCALE } from '@/lib/i18n/i18n.constants';
import { getSiteUrl } from '@/lib/site/site-config';
import { getPageBySlugAndLocale } from '@/utilities/content-registry.utility';
import { getHtmlLanguage, isSupportedLocale, localisePath } from '@/utilities/locale.utility';
import { getPlatformConnectionsMarketingContent } from '@/utilities/platform-connections-marketing-content.utility';
import { buildPublicFaqJsonLd, serializeJsonLd } from '@/utilities/structured-data.utility';

/**
 * The public page for platform connections (ADR-324): ask in a normal message, connect when asked,
 * allow what it may do, in every chat mode, with the honest limits. It names no platform, no
 * count and no plan number; the list of platforms that work is the one inside the app.
 * Server-rendered, translated per locale, the same for signed-in and signed-out visitors.
 */
export async function PlatformConnectionsOverviewPage(): Promise<React.ReactElement> {
  const requestHeaders = await headers();
  const requestedLocale = requestHeaders.get(LOCALE_REQUEST_HEADER);
  const locale = isSupportedLocale(requestedLocale) ? requestedLocale : DEFAULT_LOCALE;
  const content = getPlatformConnectionsMarketingContent(locale);
  const registryEntry = getPageBySlugAndLocale(PLATFORM_CONNECTIONS_SLUG, locale);
  const ids = PLATFORM_CONNECTIONS_SECTION_IDS;

  const canonicalUrl = new URL(
    localisePath(PLATFORM_CONNECTIONS_MARKETING_PATH, locale),
    getSiteUrl(),
  ).toString();
  const openHref = localisePath(PLATFORM_CONNECTIONS_PORTAL_PATH, locale);
  const signUpHref = localisePath(PLATFORM_CONNECTIONS_SIGN_UP_PATH, locale);

  const sections = [
    { id: ids.steps, label: content.stepsTitle },
    { id: ids.asks, label: content.asksTitle },
    { id: ids.control, label: content.controlTitle },
    { id: ids.everywhere, label: content.everywhereTitle },
    { id: ids.limits, label: content.limitsTitle },
    { id: ids.faq, label: content.faqTitle },
  ];

  const faqJsonLd = buildPublicFaqJsonLd({
    name: registryEntry?.title ?? content.title,
    description: registryEntry?.description ?? content.intro,
    canonicalUrl,
    language: getHtmlLanguage(locale),
    faq: content.faq,
  });

  return (
    <>
      <script type="application/ld+json">{serializeJsonLd(faqJsonLd)}</script>
      <EditorialPageShell
        eyebrow={content.eyebrow}
        title={content.title}
        summary={content.intro}
        sectionNavigation={<EditorialSectionNav label={content.sectionNavLabel} items={sections} />}
      >
        <div className="editorial-comparison">
          <div className="editorial-comparison__cta-actions">
            <Link className="editorial-comparison__cta-primary" href={openHref}>
              {content.openCta}
            </Link>
            <Link className="editorial-comparison__card-link" href={signUpHref}>
              {content.signUpCta}
            </Link>
            <a className="editorial-comparison__card-link" href={`#${ids.steps}`}>
              {content.howItWorksCta}
            </a>
          </div>

          <p className="editorial-comparison__note" role="note">
            {content.statusNote}
          </p>

          <ComparisonSection id={ids.steps} title={content.stepsTitle}>
            <p className="editorial-comparison__body">{content.stepsIntro}</p>
            <LiveIntelligenceItemList items={content.steps} ordered />
          </ComparisonSection>

          <ComparisonSection id={ids.asks} title={content.asksTitle}>
            <p className="editorial-comparison__body">{content.asksIntro}</p>
            <LiveIntelligenceItemList items={content.asks} />
          </ComparisonSection>

          <ComparisonSection id={ids.control} title={content.controlTitle}>
            <p className="editorial-comparison__body">{content.controlIntro}</p>
            <LiveIntelligenceItemList items={content.control} />
          </ComparisonSection>

          <ComparisonSection id={ids.everywhere} title={content.everywhereTitle}>
            <p className="editorial-comparison__body">{content.everywhereIntro}</p>
            <LiveIntelligenceItemList items={content.everywhere} />
          </ComparisonSection>

          <ComparisonSection id={ids.limits} title={content.limitsTitle}>
            <LiveIntelligenceItemList items={content.limits} />
          </ComparisonSection>

          <ComparisonSection id={ids.faq} title={content.faqTitle}>
            <ComparisonFaq title={content.faqTitle} entries={content.faq} />
          </ComparisonSection>

          <section aria-label={content.closingTitle} className="editorial-comparison__cta">
            <div>
              <h2 className="editorial-comparison__cta-copy">{content.closingTitle}</h2>
              <p className="editorial-comparison__body">{content.closingBody}</p>
            </div>
            <div className="editorial-comparison__cta-actions">
              <Link className="editorial-comparison__cta-primary" href={openHref}>
                {content.openCta}
              </Link>
              <Link className="editorial-comparison__cta-secondary" href={signUpHref}>
                {content.signUpCta}
              </Link>
            </div>
          </section>
        </div>
      </EditorialPageShell>
    </>
  );
}
