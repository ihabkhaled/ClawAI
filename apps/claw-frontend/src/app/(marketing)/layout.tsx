import { headers } from 'next/headers';

import { AdSenseHead } from '@/components/adsense/adsense-head';
import { SkipToContent } from '@/components/layout/skip-to-content';
import { MarketingDisplayCurrencyProvider } from '@/components/marketing/marketing-display-currency-provider';
import { MarketingFeedbackReporter } from '@/components/marketing/marketing-feedback-reporter';
import { MarketingFooter } from '@/components/marketing/marketing-footer';
import { MarketingHeader } from '@/components/marketing/marketing-header';
import { LOCALE_REQUEST_HEADER } from '@/constants/locale-routing.constants';
import { isDeepResearchPubliclyLaunched } from '@/lib/deep-research/deep-research-launch';
import { fetchDisplayCurrencyContext } from '@/lib/display-currency/fetch-display-currency-context';
import { DEFAULT_LOCALE } from '@/lib/i18n/i18n.constants';
import { isSupportedLocale } from '@/utilities/locale.utility';
import { buildMarketingFooterData } from '@/utilities/marketing-footer-data.utility';

export default async function MarketingLayout({
  children,
}: {
  children: React.ReactNode;
}): Promise<React.ReactElement> {
  // Resolved on the SERVER so the first paint already carries the right
  // currency. Doing it after hydration is what produces the "$10 -> EGP 515"
  // flash, and a null result simply renders canonical USD.
  const requestHeaders = await headers();
  const displayCurrency = await fetchDisplayCurrencyContext(requestHeaders);

  // The footer's links are resolved HERE, on the server, and passed down. They
  // come from the content registry, which transitively imports every marketing
  // cluster's prose in 13 languages — reading it from the 'use client' footer
  // put all of that in the shared client chunk.
  const requestedLocale = requestHeaders.get(LOCALE_REQUEST_HEADER);
  const locale = isSupportedLocale(requestedLocale) ? requestedLocale : DEFAULT_LOCALE;
  const footerData = buildMarketingFooterData(locale, await isDeepResearchPubliclyLaunched());

  return (
    <MarketingDisplayCurrencyProvider initialContext={displayCurrency}>
      <div className="flex min-h-dvh flex-col">
        {/* AdSense is mounted ONLY here — it can never appear in the (portal),
         * (auth) or (payment) trees, because they render through the root
         * layout without this component at all. Even inside this tree the
         * verification meta tag is the only thing unconditional: the loader
         * script additionally self-gates per-pathname (AdSenseScriptLoader),
         * because this group also contains non-eligible pages such as
         * /share/chat, /terms and /privacy. Both elements are hoisted to the
         * real document <head> by React even though this layout renders inside
         * <body> — see rules/38-adsense-eligibility-and-low-value-content.md. */}
        <AdSenseHead />
        <SkipToContent />
        <MarketingHeader />
        <main id="main-content" tabIndex={-1} className="flex-1 focus-visible:outline-none">
          {children}
        </main>
        <MarketingFooter {...footerData} />
        <MarketingFeedbackReporter />
      </div>
    </MarketingDisplayCurrencyProvider>
  );
}
