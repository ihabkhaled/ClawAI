import type { Metadata } from 'next';
import { headers } from 'next/headers';

import { FreeCreditNotice } from '@/components/billing/free-credit-notice';
import { DeepResearchTeaser } from '@/components/marketing/deep-research/deep-research-teaser';
import { FeaturePageTeaser } from '@/components/marketing/features/feature-page-teaser';
import { HighlightStudioTeaser } from '@/components/marketing/highlight-studio/highlight-studio-teaser';
import { PricingSection } from '@/components/marketing/home/pricing-section';
import { MarketingRequestSceneGallery } from '@/components/marketing/shared/marketing-request-scene-gallery';
import { MarketingVideoSection } from '@/components/marketing/shared/marketing-video-section';
import { VideoInChatTeaser } from '@/components/marketing/video-in-chat/video-in-chat-teaser';
import { LOCALE_REQUEST_HEADER } from '@/constants/locale-routing.constants';
import { FeatureCapability } from '@/enums/feature-capability.enum';
import { MarketingScenePage } from '@/enums/marketing-scene-page.enum';
import { MarketingVideoPlacement } from '@/enums/marketing-video-placement.enum';
import { fetchPublicHighlightPlanLimits } from '@/lib/highlights/public-highlight-plans-api';
import { DEFAULT_LOCALE } from '@/lib/i18n/i18n.constants';
import { fetchCreditNotice } from '@/lib/pricing/credit-notice-api';
import { fetchPricingStageNotice } from '@/lib/pricing/pricing-stage-api';
import { fetchPublicPricingCatalog } from '@/lib/pricing/public-pricing-api';
import { buildRequestPublicPageMetadata } from '@/lib/seo/public-page-metadata';
import { getSiteUrl } from '@/lib/site/site-config';
import { isSupportedLocale } from '@/utilities/locale.utility';
import { buildPricingJsonLd, serializeJsonLd } from '@/utilities/structured-data.utility';

export async function generateMetadata(): Promise<Metadata> {
  return buildRequestPublicPageMetadata('pricing');
}

export default async function PricingPage(): Promise<React.ReactElement> {
  const [plans, highlightPlanLimits, creditNotice, showStageNotice] = await Promise.all([
    fetchPublicPricingCatalog(),
    fetchPublicHighlightPlanLimits(),
    fetchCreditNotice(),
    fetchPricingStageNotice(),
  ]);
  const requestedLocale = (await headers()).get(LOCALE_REQUEST_HEADER);
  const locale = isSupportedLocale(requestedLocale) ? requestedLocale : DEFAULT_LOCALE;
  const canonicalUrl = new URL('/pricing', getSiteUrl()).toString();

  return (
    <>
      <script type="application/ld+json">
        {serializeJsonLd(buildPricingJsonLd(canonicalUrl, plans ?? []))}
      </script>
      <PricingSection
        initialPlans={plans}
        highlightPlanLimits={highlightPlanLimits}
        showStageNotice={showStageNotice}
        standalone
      />
      {/* What Free keeps and what needs credit; nothing when auth cannot say. */}
      <div className="px-4">
        <FreeCreditNotice notice={creditNotice} />
      </div>
      {/* Highlight Studio's limits are per plan; the page that explains them is linked here. */}
      <HighlightStudioTeaser locale={locale} />
      {/* Video in chat is paid from credit or is Free's monthly drawn video; the page that explains it. */}
      <VideoInChatTeaser locale={locale} />
      {/* Deep research: nothing until it has launched; then one live allowance line per plan. */}
      {await DeepResearchTeaser({ locale, showPlanLine: true })}
      {/* Watching a linked video follows the plan's video limit; the page that explains it is linked here. */}
      <FeaturePageTeaser locale={locale} capability={FeatureCapability.LINKS_IN_CHAT} />
      {/* Creating and converting files has its own daily numbers per plan; the page that explains them. */}
      <FeaturePageTeaser locale={locale} capability={FeatureCapability.FILES_FROM_CHAT} />
      <MarketingRequestSceneGallery page={MarketingScenePage.PRICING} />
      <MarketingVideoSection placement={MarketingVideoPlacement.PRICING} />
    </>
  );
}
