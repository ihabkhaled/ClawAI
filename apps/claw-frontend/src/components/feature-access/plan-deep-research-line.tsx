import { Check } from 'lucide-react';
import type { ReactElement } from 'react';

import { useTranslation } from '@/lib/i18n';
import type { PlanDeepResearchLineProps } from '@/types/feature-access.types';
import { formatMicroUsd } from '@/utilities/credit.utility';
import { deepResearchPlanLine } from '@/utilities/deep-research-plan-line.utility';

/** The Deep research line of a plan card. Draws nothing until the catalogue serves it. */
export function PlanDeepResearchLine({
  jobsPerMonth,
  overagePriceMicroUsd,
}: PlanDeepResearchLineProps): ReactElement | null {
  const { t, locale } = useTranslation();
  const line = deepResearchPlanLine({
    jobsPerMonth,
    overagePriceMicroUsd,
    formatPrice: (microUsd) => formatMicroUsd(microUsd, locale),
  });
  if (line === null) {
    return null;
  }
  return (
    <p className="flex items-start gap-2 text-sm" data-testid="plan-deep-research-line">
      <Check className="text-success mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      <span className="min-w-0">{t(line.key, line.params)}</span>
    </p>
  );
}
