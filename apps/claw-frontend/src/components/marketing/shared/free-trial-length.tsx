'use client';

import type { ReactElement } from 'react';

import { useTranslation } from '@/lib/i18n';
import type { FreeTrialLengthProps } from '@/types/public-pricing.types';

/** The free trial length as the plan catalog has it now; no page text carries the number. */
export function FreeTrialLength({ days }: FreeTrialLengthProps): ReactElement {
  const { t } = useTranslation();
  return (
    <p data-testid="free-trial-length" className="text-foreground mt-4 text-base font-semibold">
      {t('marketing.pricing.trialLength', { days })}
    </p>
  );
}
