import Link from 'next/link';

import { ComparisonSection } from '@/components/marketing/compare/comparison-section';
import {
  DEEP_RESEARCH_PRICING_PATH,
  DEEP_RESEARCH_SECTION_IDS,
} from '@/constants/deep-research-marketing.constants';
import type { DeepResearchPlanLimitsProps } from '@/types/deep-research-marketing.types';
import { formatMicroUsd } from '@/utilities/credit.utility';
import { getDeepResearchMarketingContent } from '@/utilities/deep-research-marketing-content.utility';
import { fillTemplate } from '@/utilities/deep-research-plan-facts.utility';
import { localisePath } from '@/utilities/locale.utility';

/**
 * What every plan includes, one card per plan, from the LIVE plan catalogue. Server component. With
 * no facts it draws nothing, never a figure of its own: the allowance and the price above it are
 * plan data, not copy.
 */
export function DeepResearchPlanLimits({
  facts,
  locale,
}: DeepResearchPlanLimitsProps): React.ReactElement | null {
  if (facts === null || facts.plans.length === 0) {
    return null;
  }
  const content = getDeepResearchMarketingContent(locale);
  const describe = (jobsPerMonth: number | null): string => {
    if (jobsPerMonth === null) {
      return content.plansUnlimited;
    }
    if (jobsPerMonth === 0) {
      return content.plansNone;
    }
    return fillTemplate(content.plansJobs, {
      count: new Intl.NumberFormat(locale).format(jobsPerMonth),
    });
  };

  return (
    <ComparisonSection id={DEEP_RESEARCH_SECTION_IDS.plans} title={content.plansTitle}>
      <p className="editorial-comparison__body">{content.plansIntro}</p>
      <ul className="editorial-comparison__cards" data-testid="deep-research-plan-limits">
        {facts.plans.map((plan) => (
          <li key={plan.slug} className="editorial-comparison__card" data-plan={plan.slug}>
            <h3 className="editorial-comparison__card-name">{plan.name}</h3>
            <p className="editorial-comparison__body">
              <bdi>{describe(plan.jobsPerMonth)}</bdi>
            </p>
            {plan.maxCostMicroUsdPerJob === null || plan.jobsPerMonth === 0 ? null : (
              <p className="editorial-comparison__body" data-testid="deep-research-plan-cap">
                <bdi>
                  {fillTemplate(content.plansPerJobCap, {
                    amount: formatMicroUsd(plan.maxCostMicroUsdPerJob, locale),
                  })}
                </bdi>
              </p>
            )}
          </li>
        ))}
      </ul>
      {facts.overagePriceMicroUsd === null ? null : (
        <p className="editorial-comparison__note">
          {fillTemplate(content.plansOverage, {
            price: formatMicroUsd(facts.overagePriceMicroUsd, locale),
          })}
        </p>
      )}
      <div className="editorial-comparison__cta-actions">
        <Link
          className="editorial-comparison__card-link"
          href={localisePath(DEEP_RESEARCH_PRICING_PATH, locale)}
        >
          {content.plansPricingCta}
        </Link>
      </div>
    </ComparisonSection>
  );
}
