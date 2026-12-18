import { MICRO_USD_PER_MINOR_UNIT } from '@claw/shared-constants';
import { Check } from 'lucide-react';
import type { ReactElement } from 'react';

import { CREDIT_WALLET_CURRENCY } from '@/constants/credit.constants';
import { useMoneyFormatter } from '@/hooks/display-currency/use-money-formatter';
import { useTranslation } from '@/lib/i18n';
import type { PlanDeepResearchLineProps } from '@/types/feature-access.types';
import {
  deepResearchPerJobCapLine,
  deepResearchPlanLine,
} from '@/utilities/deep-research-plan-line.utility';

/**
 * The Deep research line of a plan card. Draws nothing until the catalogue serves it. The monthly number is the
 * plan's; the price is the plan's own price (or the global one), converted for display only.
 */
export function PlanDeepResearchLine({
  jobsPerMonth,
  overagePriceMicroUsd,
  maxCostMicroUsdPerJob,
}: PlanDeepResearchLineProps): ReactElement | null {
  const { t } = useTranslation();
  const formatMoney = useMoneyFormatter();
  // Shown in the visitor's display currency (rule 45); the charge itself stays USD, the wallet's currency.
  const formatPrice = (microUsd: number): string =>
    formatMoney(Math.round(microUsd / MICRO_USD_PER_MINOR_UNIT), CREDIT_WALLET_CURRENCY);
  const line = deepResearchPlanLine({ jobsPerMonth, overagePriceMicroUsd, formatPrice });
  if (line === null) {
    return null;
  }
  // The money cap per job rides on the same line: shown only with the plan's job count.
  const capLine = deepResearchPerJobCapLine(maxCostMicroUsdPerJob, formatPrice);
  return (
    <>
      <p className="flex items-start gap-2 text-sm" data-testid="plan-deep-research-line">
        <Check className="text-success mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        <span className="min-w-0">{t(line.key, line.params)}</span>
      </p>
      {capLine === null ? null : (
        <p className="flex items-start gap-2 text-sm" data-testid="plan-deep-research-cap-line">
          <Check className="text-success mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="min-w-0">{t(capLine.key, capLine.params)}</span>
        </p>
      )}
    </>
  );
}
