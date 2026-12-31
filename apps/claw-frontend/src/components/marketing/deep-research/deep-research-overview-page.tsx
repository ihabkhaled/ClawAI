import { headers } from 'next/headers';
import Link from 'next/link';
import { notFound } from 'next/navigation';

import { DeepResearchPriceRules } from '@/components/billing/deep-research-price-rules';
import { PricingStageNotice } from '@/components/billing/pricing-stage-notice';
import { ComparisonFaq } from '@/components/marketing/compare/comparison-faq';
import { ComparisonSection } from '@/components/marketing/compare/comparison-section';
import { DeepResearchPlanLimits } from '@/components/marketing/deep-research/deep-research-plan-limits';
import { DeepResearchReportOutline } from '@/components/marketing/deep-research/deep-research-report-outline';
import { LiveIntelligenceItemList } from '@/components/marketing/live-intelligence/live-intelligence-item-list';
import { EditorialPageShell } from '@/components/marketing/shared/editorial-page-shell';
import { EditorialSectionNav } from '@/components/marketing/shared/editorial-section-nav';
import {
  DEEP_RESEARCH_MARKETING_PATH,
  DEEP_RESEARCH_PORTAL_PATH,
  DEEP_RESEARCH_SECTION_IDS,
  DEEP_RESEARCH_SIGN_UP_PATH,
  DEEP_RESEARCH_SLUG,
  READING_THE_WEB_PATH,
} from '@/constants/deep-research-marketing.constants';
import { LOCALE_REQUEST_HEADER } from '@/constants/locale-routing.constants';
import {
  getDeepResearchPlanFacts,
  isDeepResearchPubliclyLaunched,
} from '@/lib/deep-research/deep-research-launch';
import { DEFAULT_LOCALE } from '@/lib/i18n/i18n.constants';
import { fetchPricingStage } from '@/lib/pricing/pricing-stage-api';
import { getSiteUrl } from '@/lib/site/site-config';
import { getPageBySlugAndLocale } from '@/utilities/content-registry.utility';
import {
  deepResearchFaq,
  getDeepResearchMarketingContent,
} from '@/utilities/deep-research-marketing-content.utility';
import { getHtmlLanguage, isSupportedLocale, localisePath } from '@/utilities/locale.utility';
import { buildPublicFaqJsonLd, serializeJsonLd } from '@/utilities/structured-data.utility';

/**
 * The public page for Deep research: what the visitor gets, the outline every report follows
 * (marked as an example), where it looks, the live per-plan allowance, honest limits and the
 * questions people ask. Server-rendered, translated per locale. It answers 404 until Deep research
 * has launched publicly (both launch keys), so an unreleased feature is never reachable or listed.
 */
export async function DeepResearchOverviewPage(): Promise<React.ReactElement> {
  if (!(await isDeepResearchPubliclyLaunched())) {
    notFound();
  }
  const requestHeaders = await headers();
  const requestedLocale = requestHeaders.get(LOCALE_REQUEST_HEADER);
  const locale = isSupportedLocale(requestedLocale) ? requestedLocale : DEFAULT_LOCALE;
  const content = getDeepResearchMarketingContent(locale);
  const registryEntry = getPageBySlugAndLocale(DEEP_RESEARCH_SLUG, locale);
  const ids = DEEP_RESEARCH_SECTION_IDS;
  const planFacts = await getDeepResearchPlanFacts();
  const stage = await fetchPricingStage();
  // Under the newer price rule no plan includes a run: the counts and the flat price are not drawn.
  const paidFromCredit = stage.deepResearchRule !== null;
  const facts = paidFromCredit ? null : planFacts;
  const faq = deepResearchFaq(content, paidFromCredit);

  const canonicalUrl = new URL(
    localisePath(DEEP_RESEARCH_MARKETING_PATH, locale),
    getSiteUrl(),
  ).toString();
  const openHref = localisePath(DEEP_RESEARCH_PORTAL_PATH, locale);
  const signUpHref = localisePath(DEEP_RESEARCH_SIGN_UP_PATH, locale);
  const readingHref = localisePath(READING_THE_WEB_PATH, locale);

  const sections = [
    { id: ids.gets, label: content.getsTitle },
    { id: ids.anatomy, label: content.anatomyTitle },
    { id: ids.sources, label: content.sourcesTitle },
    ...(facts === null ? [] : [{ id: ids.plans, label: content.plansTitle }]),
    { id: ids.honest, label: content.honestTitle },
    { id: ids.faq, label: content.faqTitle },
  ];

  const faqJsonLd = buildPublicFaqJsonLd({
    name: registryEntry?.title ?? content.title,
    description: registryEntry?.description ?? content.intro,
    canonicalUrl,
    language: getHtmlLanguage(locale),
    faq,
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
            <a className="editorial-comparison__card-link" href={`#${ids.gets}`}>
              {content.getsCta}
            </a>
          </div>

          <p className="editorial-comparison__note" role="note">
            {content.scopeNote}
          </p>

          {stage.notice ? <PricingStageNotice /> : null}
          <DeepResearchPriceRules rule={stage.deepResearchRule} />

          <ComparisonSection id={ids.gets} title={content.getsTitle}>
            <p className="editorial-comparison__body">{content.getsIntro}</p>
            <LiveIntelligenceItemList items={content.gets} />
          </ComparisonSection>

          <ComparisonSection id={ids.anatomy} title={content.anatomyTitle}>
            <p className="editorial-comparison__body">{content.anatomyIntro}</p>
            <DeepResearchReportOutline label={content.anatomyLabel} items={content.anatomy} />
          </ComparisonSection>

          <ComparisonSection id={ids.sources} title={content.sourcesTitle}>
            <p className="editorial-comparison__body">{content.sourcesIntro}</p>
            <LiveIntelligenceItemList items={content.sources} />
            <p className="editorial-comparison__note">{content.sourcesNote}</p>
            <div className="editorial-comparison__cta-actions">
              <Link className="editorial-comparison__card-link" href={readingHref}>
                {content.howWeReadCta}
              </Link>
            </div>
          </ComparisonSection>

          <DeepResearchPlanLimits facts={facts} locale={locale} />

          <ComparisonSection id={ids.honest} title={content.honestTitle}>
            <LiveIntelligenceItemList items={content.honest} />
          </ComparisonSection>

          <ComparisonSection id={ids.faq} title={content.faqTitle}>
            <ComparisonFaq title={content.faqTitle} entries={faq} />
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
