import { headers } from 'next/headers';
import Link from 'next/link';
import { notFound } from 'next/navigation';

import { ComparisonFaq } from '@/components/marketing/compare/comparison-faq';
import { ComparisonSection } from '@/components/marketing/compare/comparison-section';
import { LiveIntelligenceItemList } from '@/components/marketing/live-intelligence/live-intelligence-item-list';
import { EditorialPageShell } from '@/components/marketing/shared/editorial-page-shell';
import { EditorialSectionNav } from '@/components/marketing/shared/editorial-section-nav';
import { VideoInChatDemos } from '@/components/marketing/video-in-chat/video-in-chat-demos';
import { VideoInChatShots } from '@/components/marketing/video-in-chat/video-in-chat-shots';
import { LOCALE_REQUEST_HEADER } from '@/constants/locale-routing.constants';
import {
  VIDEO_IN_CHAT_MARKETING_PATH,
  VIDEO_IN_CHAT_PORTAL_PATH,
  VIDEO_IN_CHAT_PRICING_PATH,
  VIDEO_IN_CHAT_PUBLIC_PAGE_LAUNCHED,
  VIDEO_IN_CHAT_SECTION_IDS,
  VIDEO_IN_CHAT_SIGN_UP_PATH,
  VIDEO_IN_CHAT_SLUG,
} from '@/constants/video-in-chat-marketing.constants';
import { DEFAULT_LOCALE } from '@/lib/i18n/i18n.constants';
import { getSiteUrl } from '@/lib/site/site-config';
import { getPageBySlugAndLocale } from '@/utilities/content-registry.utility';
import { getHtmlLanguage, isSupportedLocale, localisePath } from '@/utilities/locale.utility';
import { buildPublicFaqJsonLd, serializeJsonLd } from '@/utilities/structured-data.utility';
import { getVideoInChatMarketingContent } from '@/utilities/video-in-chat-marketing-content.utility';

/**
 * The public page for voice and video made in chat: what the visitor gets, how a video is made,
 * filmed versus drawn, honest limits, what it costs and the questions people ask. Server-rendered,
 * translated per locale. It answers 404 until `VIDEO_IN_CHAT_PUBLIC_PAGE_LAUNCHED` is true, so an
 * unreleased feature is never reachable.
 */
export async function VideoInChatOverviewPage(): Promise<React.ReactElement> {
  if (!VIDEO_IN_CHAT_PUBLIC_PAGE_LAUNCHED) {
    notFound();
  }
  const requestHeaders = await headers();
  const requestedLocale = requestHeaders.get(LOCALE_REQUEST_HEADER);
  const locale = isSupportedLocale(requestedLocale) ? requestedLocale : DEFAULT_LOCALE;
  const content = getVideoInChatMarketingContent(locale);
  const registryEntry = getPageBySlugAndLocale(VIDEO_IN_CHAT_SLUG, locale);
  const ids = VIDEO_IN_CHAT_SECTION_IDS;

  const canonicalUrl = new URL(
    localisePath(VIDEO_IN_CHAT_MARKETING_PATH, locale),
    getSiteUrl(),
  ).toString();
  const openHref = localisePath(VIDEO_IN_CHAT_PORTAL_PATH, locale);
  const signUpHref = localisePath(VIDEO_IN_CHAT_SIGN_UP_PATH, locale);
  const pricingHref = localisePath(VIDEO_IN_CHAT_PRICING_PATH, locale);

  const sections = [
    { id: ids.demo, label: content.demoTitle },
    { id: ids.screens, label: content.shotsTitle },
    { id: ids.gets, label: content.getsTitle },
    { id: ids.steps, label: content.stepsTitle },
    { id: ids.kinds, label: content.kindsTitle },
    { id: ids.honest, label: content.honestTitle },
    { id: ids.cost, label: content.costTitle },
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
            <a className="editorial-comparison__card-link" href={`#${ids.gets}`}>
              {content.getsCta}
            </a>
          </div>

          <p className="editorial-comparison__note" role="note">
            {content.scopeNote}
          </p>

          <ComparisonSection id={ids.demo} title={content.demoTitle}>
            <VideoInChatDemos content={content} />
          </ComparisonSection>

          <ComparisonSection id={ids.screens} title={content.shotsTitle}>
            <VideoInChatShots content={content} />
          </ComparisonSection>

          <ComparisonSection id={ids.gets} title={content.getsTitle}>
            <p className="editorial-comparison__body">{content.getsIntro}</p>
            <LiveIntelligenceItemList items={content.gets} />
          </ComparisonSection>

          <ComparisonSection id={ids.steps} title={content.stepsTitle}>
            <p className="editorial-comparison__body">{content.stepsIntro}</p>
            <LiveIntelligenceItemList items={content.steps} ordered />
          </ComparisonSection>

          <ComparisonSection id={ids.kinds} title={content.kindsTitle}>
            <p className="editorial-comparison__body">{content.kindsIntro}</p>
            <LiveIntelligenceItemList items={content.kinds} />
          </ComparisonSection>

          <ComparisonSection id={ids.honest} title={content.honestTitle}>
            <LiveIntelligenceItemList items={content.honest} />
          </ComparisonSection>

          <ComparisonSection id={ids.cost} title={content.costTitle}>
            <p className="editorial-comparison__body">{content.costIntro}</p>
            <LiveIntelligenceItemList items={content.cost} />
            <div className="editorial-comparison__cta-actions">
              <Link className="editorial-comparison__card-link" href={pricingHref}>
                {content.pricingCta}
              </Link>
            </div>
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
