import type { HighlightEstimateResponse } from '@claw/shared-types';

import type { TranslateFunction } from '@/types';
import { formatMicroUsd } from '@/utilities/credit.utility';

/**
 * "About $1.00 to $2.50", or one figure when both ends read the same. The two are compared as shown,
 * so two amounts that round to the same cents are never printed twice.
 */
export function highlightPriceLine(
  estimate: Pick<HighlightEstimateResponse, 'lowMicroUsd' | 'highMicroUsd'>,
  t: TranslateFunction,
  locale: string,
): string {
  const low = formatMicroUsd(estimate.lowMicroUsd, locale);
  const high = formatMicroUsd(estimate.highMicroUsd, locale);
  return low === high
    ? t('highlights.estimate.about', { amount: high })
    : t('highlights.estimate.range', { low, high });
}
