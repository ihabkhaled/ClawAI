import Link from 'next/link';

import { DeepResearchPriceRules } from '@/components/billing/deep-research-price-rules';
import { buttonVariants } from '@/components/ui/button';
import { DEEP_RESEARCH_MARKETING_PATH } from '@/constants/deep-research-marketing.constants';
import {
  getDeepResearchPlanFacts,
  isDeepResearchPubliclyLaunched,
} from '@/lib/deep-research/deep-research-launch';
import { fetchPricingStage } from '@/lib/pricing/pricing-stage-api';
import type { DeepResearchTeaserProps } from '@/types/deep-research-marketing.types';
import { formatMicroUsd } from '@/utilities/credit.utility';
import { getDeepResearchMarketingContent } from '@/utilities/deep-research-marketing-content.utility';
import { fillTemplate } from '@/utilities/deep-research-plan-facts.utility';
import { localisePath } from '@/utilities/locale.utility';

/**
 * The band that leads to the Deep research page, on the homepage, the features hub and the pricing
 * page. It renders NOTHING until Deep research has launched publicly (both launch keys, see
 * `deep-research-launch.ts`): an unreleased feature is not advertised. On the pricing page it also
 * draws one live line per plan from the catalogue. Server component: it reads the 13-language copy,
 * which must not reach the client bundle (rules/47).
 */
export async function DeepResearchTeaser({
  locale,
  showPlanLine = false,
}: DeepResearchTeaserProps): Promise<React.ReactElement | null> {
  if (!(await isDeepResearchPubliclyLaunched())) {
    return null;
  }
  const content = getDeepResearchMarketingContent(locale);
  const { deepResearchRule } = await fetchPricingStage();
  // Under the newer price rule no plan includes a run, so there is no per-plan line to draw.
  const facts = showPlanLine && deepResearchRule === null ? await getDeepResearchPlanFacts() : null;
  const count = (jobs: number | null): string => {
    if (jobs === null) {
      return content.plansUnlimited;
    }
    if (jobs === 0) {
      return content.plansNone;
    }
    return fillTemplate(content.plansJobs, { count: new Intl.NumberFormat(locale).format(jobs) });
  };

  return (
    <section
      aria-labelledby="deep-research-teaser"
      className="border-border bg-card mx-auto my-10 w-full max-w-5xl rounded-xl border p-6 sm:p-8"
    >
      <p className="text-primary text-xs font-semibold tracking-wide uppercase">
        {content.eyebrow}
      </p>
      <h2 id="deep-research-teaser" className="text-foreground mt-2 text-2xl font-bold">
        {content.title}
      </h2>
      <p className="text-muted-foreground mt-3">{content.teaserBody}</p>
      <DeepResearchPriceRules rule={deepResearchRule} className="mt-4" />
      {facts === null ? null : (
        <>
          <ul className="text-muted-foreground mt-3 flex flex-wrap gap-x-4 gap-y-1 text-sm">
            {facts.plans.map((plan) => (
              <li key={plan.slug}>
                {plan.name}: <bdi>{count(plan.jobsPerMonth)}</bdi>
              </li>
            ))}
          </ul>
          {facts.overagePriceMicroUsd === null ? null : (
            <p className="text-muted-foreground mt-2 text-sm">
              {fillTemplate(content.plansOverage, {
                price: formatMicroUsd(facts.overagePriceMicroUsd, locale),
              })}
            </p>
          )}
        </>
      )}
      <Link
        href={localisePath(DEEP_RESEARCH_MARKETING_PATH, locale)}
        className={buttonVariants({
          variant: 'outline',
          className: 'mt-5 h-auto min-h-11 whitespace-normal',
        })}
      >
        {content.teaserCta}
      </Link>
    </section>
  );
}
