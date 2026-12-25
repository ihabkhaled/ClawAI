import type { ReactElement } from 'react';

import type { PlanUsageNoteProps } from '@/types/billing-component.types';

/**
 * What a plan card's token numbers mean: they are an upper bound, and the monthly usage limit applies too. No amount
 * is named: only administrators see the limit's amount.
 */
export function PlanUsageNote({ t }: PlanUsageNoteProps): ReactElement {
  return (
    <p className="text-muted-foreground text-xs" data-testid="plan-usage-note">
      {t('marketing.pricing.tokenCeiling')}
    </p>
  );
}
