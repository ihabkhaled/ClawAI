import type { ReactElement } from 'react';

import type { ModelCostStandInNoticeProps } from '@/types/model-cost.types';
import { isStandInPriceRow } from '@/utilities/model-cost-form.utility';
import { formatMicroUsdPerMillionAsUsd, isolateLtrAmount } from '@/utilities/model-cost.utility';

/**
 * Says that a model has no price of its own. The stand-in rates billing uses
 * today are shown as text only, never as field values.
 */
export function ModelCostStandInNotice({
  row,
  t,
}: ModelCostStandInNoticeProps): ReactElement | null {
  if (!isStandInPriceRow(row)) {
    return null;
  }
  // A row opened from "Needs a price" carries no rates, so only the first line shows.
  const input = formatMicroUsdPerMillionAsUsd(row.inputPerMillionMicroUsd);
  const output = formatMicroUsdPerMillionAsUsd(row.outputPerMillionMicroUsd);
  return (
    <div role="note" className="bg-muted text-foreground rounded-md border p-3 text-sm">
      <p>{t('adminModelCosts.form.noOwnPrice')}</p>
      {input === null || output === null ? null : (
        <p className="text-muted-foreground mt-1 text-xs">
          {t('adminModelCosts.form.standInRates', {
            input: isolateLtrAmount(input),
            output: isolateLtrAmount(output),
          })}
        </p>
      )}
    </div>
  );
}
