import Link from 'next/link';

import { ComparisonSection } from '@/components/marketing/compare/comparison-section';
import {
  HIGHLIGHT_STUDIO_PRICING_PATH,
  HIGHLIGHT_STUDIO_SECTION_IDS,
} from '@/constants/highlight-studio-marketing.constants';
import { getTranslation } from '@/lib/i18n/translations';
import type { HighlightPlanLimitsSectionProps } from '@/types/highlight-plan-limits.types';
import { buildHighlightPlanRows } from '@/utilities/highlight-plan-limits.utility';
import { localisePath } from '@/utilities/locale.utility';

/**
 * What every plan can do in Highlight Studio, one card per plan, from the LIVE policy. Server
 * component: the figures were read a minute ago at most and are formatted for the visitor's
 * language here. With no data it draws nothing, never a figure of its own.
 */
export function HighlightStudioPlanLimits({
  plans,
  names,
  locale,
}: HighlightPlanLimitsSectionProps): React.ReactElement | null {
  if (plans === null || plans.length === 0) {
    return null;
  }
  const t = (key: string, params?: Record<string, string | number>): string =>
    getTranslation(locale, key, params);
  const rows = buildHighlightPlanRows({ plans, names, currentSlug: null, t, locale });
  const facts = [
    { label: t('highlightPlans.marketing.jobsPerMonth'), pick: 'jobsPerMonth' },
    { label: t('highlightPlans.marketing.jobsPerDay'), pick: 'jobsPerDay' },
    { label: t('highlightPlans.marketing.longestVideo'), pick: 'longestVideo' },
    { label: t('highlightPlans.marketing.clipsPerJob'), pick: 'clipsPerJob' },
    { label: t('highlightPlans.marketing.outputQuality'), pick: 'outputQuality' },
  ] as const;

  return (
    <ComparisonSection
      id={HIGHLIGHT_STUDIO_SECTION_IDS.plans}
      title={t('highlightPlans.marketing.title')}
    >
      <p className="editorial-comparison__body">{t('highlightPlans.marketing.intro')}</p>
      <ul className="editorial-comparison__cards" data-testid="highlight-plan-limits">
        {rows.map((row) => (
          <li key={row.slug} className="editorial-comparison__card" data-plan={row.slug}>
            <h3 className="editorial-comparison__card-name">{row.name}</h3>
            <dl className="editorial-comparison__facts">
              {facts.map((fact) => (
                <div key={fact.pick} className="editorial-comparison__fact">
                  <dt>{fact.label}</dt>
                  <dd>
                    <bdi>{row[fact.pick]}</bdi>
                  </dd>
                </div>
              ))}
            </dl>
          </li>
        ))}
      </ul>
      <p className="editorial-comparison__note">{t('highlightPlans.marketing.note')}</p>
      <div className="editorial-comparison__cta-actions">
        <Link
          className="editorial-comparison__card-link"
          href={localisePath(HIGHLIGHT_STUDIO_PRICING_PATH, locale)}
        >
          {t('highlightPlans.marketing.pricingCta')}
        </Link>
      </div>
    </ComparisonSection>
  );
}
