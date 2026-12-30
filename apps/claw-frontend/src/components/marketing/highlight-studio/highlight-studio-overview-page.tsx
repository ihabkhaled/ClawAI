import { headers } from 'next/headers';
import Link from 'next/link';

import { PricingStageNotice } from '@/components/billing/pricing-stage-notice';
import { ComparisonFaq } from '@/components/marketing/compare/comparison-faq';
import { ComparisonSection } from '@/components/marketing/compare/comparison-section';
import { HighlightStudioPlanLimits } from '@/components/marketing/highlight-studio/highlight-studio-plan-limits';
import { HighlightStudioScreenshotFigure } from '@/components/marketing/highlight-studio/highlight-studio-screenshot-figure';
import { HighlightStudioStepList } from '@/components/marketing/highlight-studio/highlight-studio-step-list';
import { LiveIntelligenceItemList } from '@/components/marketing/live-intelligence/live-intelligence-item-list';
import { EditorialPageShell } from '@/components/marketing/shared/editorial-page-shell';
import { EditorialSectionNav } from '@/components/marketing/shared/editorial-section-nav';
import { MarketingVideoSection } from '@/components/marketing/shared/marketing-video-section';
import {
  HIGHLIGHT_STUDIO_HERO_SCREENSHOT,
  HIGHLIGHT_STUDIO_MARKETING_PATH,
  HIGHLIGHT_STUDIO_PLATFORMS_PATH,
  HIGHLIGHT_STUDIO_PORTAL_PATH,
  HIGHLIGHT_STUDIO_SECTION_IDS,
  HIGHLIGHT_STUDIO_SIGN_UP_PATH,
  HIGHLIGHT_STUDIO_SLUG,
} from '@/constants/highlight-studio-marketing.constants';
import { LOCALE_REQUEST_HEADER } from '@/constants/locale-routing.constants';
import { MarketingVideoPlacement } from '@/enums/marketing-video-placement.enum';
import { fetchPublicHighlightPlanLimits } from '@/lib/highlights/public-highlight-plans-api';
import { DEFAULT_LOCALE } from '@/lib/i18n/i18n.constants';
import { getTranslation } from '@/lib/i18n/translations';
import { fetchPricingStageNotice } from '@/lib/pricing/pricing-stage-api';
import { fetchPublicPricingCatalog } from '@/lib/pricing/public-pricing-api';
import { getSiteUrl } from '@/lib/site/site-config';
import { getPageBySlugAndLocale } from '@/utilities/content-registry.utility';
import { planNamesBySlug } from '@/utilities/highlight-plan-limits.utility';
import {
  buildHighlightStudioStepViews,
  getHighlightStudioMarketingContent,
} from '@/utilities/highlight-studio-marketing-content.utility';
import { getHtmlLanguage, isSupportedLocale, localisePath } from '@/utilities/locale.utility';
import { buildPublicFaqJsonLd, serializeJsonLd } from '@/utilities/structured-data.utility';

/**
 * The public page for Highlight Studio: the hero with its launch label, the click-to-play demo video
 * of one real job, the five steps with real screenshots, the kinds of moments, how a long video is
 * read, what every clip comes with, honest limits and the questions people ask. Server-rendered,
 * translated per locale, and the same for signed-in and signed-out visitors: `/highlights` asks a
 * signed-out visitor to sign in.
 */
export async function HighlightStudioOverviewPage(): Promise<React.ReactElement> {
  const requestHeaders = await headers();
  const requestedLocale = requestHeaders.get(LOCALE_REQUEST_HEADER);
  const locale = isSupportedLocale(requestedLocale) ? requestedLocale : DEFAULT_LOCALE;
  const content = getHighlightStudioMarketingContent(locale);
  const registryEntry = getPageBySlugAndLocale(HIGHLIGHT_STUDIO_SLUG, locale);
  const ids = HIGHLIGHT_STUDIO_SECTION_IDS;
  const steps = buildHighlightStudioStepViews(content);

  const canonicalUrl = new URL(
    localisePath(HIGHLIGHT_STUDIO_MARKETING_PATH, locale),
    getSiteUrl(),
  ).toString();
  const openHref = localisePath(HIGHLIGHT_STUDIO_PORTAL_PATH, locale);
  const signUpHref = localisePath(HIGHLIGHT_STUDIO_SIGN_UP_PATH, locale);
  const platformsHref = localisePath(HIGHLIGHT_STUDIO_PLATFORMS_PATH, locale);

  // The per-plan numbers are read live (60 s). Unreachable or a 503: no numbers section at all,
  // never a figure written into the copy. The plan names are the pricing page's own.
  const limitPlans = await fetchPublicHighlightPlanLimits();
  const planNames = planNamesBySlug(limitPlans === null ? null : await fetchPublicPricingCatalog());
  // Only beside the plan numbers: with no numbers section there is no price or limit to qualify.
  const showStageNotice = limitPlans !== null && (await fetchPricingStageNotice());

  const sections = [
    { id: ids.steps, label: content.stepsTitle },
    { id: ids.moments, label: content.momentsTitle },
    { id: ids.analysis, label: content.analysisTitle },
    { id: ids.output, label: content.outputTitle },
    ...(limitPlans === null
      ? []
      : [{ id: ids.plans, label: getTranslation(locale, 'highlightPlans.marketing.title') }]),
    { id: ids.limits, label: content.limitsTitle },
    { id: ids.faq, label: content.faqTitle },
  ];

  // Awaited here, like the feature capability page: the section reads the request locale itself.
  const demoVideo = await MarketingVideoSection({
    placement: MarketingVideoPlacement.HIGHLIGHT_STUDIO,
    contained: false,
  });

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
          {/* `__cta-secondary` paints paper-coloured text and border for the inverted ink panel
              at the foot of the page. On the paper ground up here it is invisible (colour,
              border and ground all equal, in both themes), so the secondary links on paper use
              the card link: circuit-coloured text, vertically centred, that underlines on hover. */}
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
            {content.launchNote}
          </p>
          <HighlightStudioScreenshotFigure
            screenshot={HIGHLIGHT_STUDIO_HERO_SCREENSHOT}
            alt={content.heroAlt}
            caption={content.screenshotNote}
            isPriority
          />

          {demoVideo}

          <ComparisonSection id={ids.steps} title={content.stepsTitle}>
            <p className="editorial-comparison__body">{content.stepsIntro}</p>
            <HighlightStudioStepList steps={steps} />
            <div className="editorial-comparison__cta-actions">
              <Link className="editorial-comparison__card-link" href={platformsHref}>
                {content.platformsCta}
              </Link>
            </div>
          </ComparisonSection>

          <ComparisonSection id={ids.moments} title={content.momentsTitle}>
            <p className="editorial-comparison__body">{content.momentsIntro}</p>
            <LiveIntelligenceItemList items={content.moments} />
            <p className="editorial-comparison__note">{content.momentsNote}</p>
          </ComparisonSection>

          <ComparisonSection id={ids.analysis} title={content.analysisTitle}>
            <p className="editorial-comparison__body">{content.analysisIntro}</p>
            <LiveIntelligenceItemList items={content.analysis} ordered />
            <p className="editorial-comparison__note">{content.analysisNote}</p>
          </ComparisonSection>

          <ComparisonSection id={ids.output} title={content.outputTitle}>
            <p className="editorial-comparison__body">{content.outputIntro}</p>
            <LiveIntelligenceItemList items={content.output} />
          </ComparisonSection>

          {showStageNotice ? <PricingStageNotice /> : null}
          <HighlightStudioPlanLimits plans={limitPlans} names={planNames} locale={locale} />

          <ComparisonSection id={ids.limits} title={content.limitsTitle}>
            <LiveIntelligenceItemList items={content.limits} />
          </ComparisonSection>

          <ComparisonSection id={ids.faq} title={content.faqTitle}>
            <ComparisonFaq title={content.faqTitle} entries={content.faq} />
          </ComparisonSection>

          {/* The panel is inverted: `__section-heading` paints ink on an ink ground there, so
              the title takes `__cta-copy`, which inherits the panel's own paper colour. The panel
              lays out two children (copy, then buttons), so the title and the sentence share one
              wrapper: loose children sit side by side and squeeze each other. */}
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
