import type { HighlightMaybeListResponse, HighlightPickMaybeRequest } from '@claw/shared-types';

import type { TranslateFunction } from '@/types';
import { formatMicroUsd } from '@/utilities/credit.utility';

/** A pick that needs a higher approved maximum carries it; otherwise the body is empty. */
export function highlightMaybePickBody(
  list: HighlightMaybeListResponse | undefined,
): HighlightPickMaybeRequest {
  const required = list?.requiredApprovedMaxMicroUsd ?? null;
  return required === null ? {} : { approvedMaxMicroUsd: required };
}

/** What a pick costs, for a row: "No charge" when the plan prices a file at zero. */
export function highlightMaybePriceText(
  list: HighlightMaybeListResponse | undefined,
  t: TranslateFunction,
  locale: string,
): string {
  const cost = list?.pickCostMicroUsd ?? 0;
  return cost <= 0
    ? t('highlights.maybe.free')
    : t('highlights.maybe.cost', { amount: formatMicroUsd(cost, locale) });
}

/** The confirm dialog text: the price, then the raised maximum when the job needs one. */
export function highlightMaybeConfirmText(
  list: HighlightMaybeListResponse | undefined,
  t: TranslateFunction,
  locale: string,
): string {
  const amount = formatMicroUsd(list?.pickCostMicroUsd ?? 0, locale);
  const required = list?.requiredApprovedMaxMicroUsd ?? null;
  const price = t('highlights.maybe.confirmDescription', { amount });
  return required === null
    ? price
    : `${price} ${t('highlights.maybe.confirmRaise', { amount: formatMicroUsd(required, locale) })}`;
}
