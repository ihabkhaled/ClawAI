import { BASIS_POINTS_DENOMINATOR } from '@claw/shared-constants';

import {
  MICRO_USD_PER_MINOR_UNIT,
  MONTHS_PER_YEAR,
  PERCENT_FRACTION_PATTERN,
  PERCENT_WHOLE_PATTERN,
  BASIS_POINTS_PER_PERCENT,
} from '@/constants/plan-share.constants';
import { BillingInterval } from '@/enums/billing.enum';
import type { AdminPlanPriceVersion } from '@/types/admin-plan-price.types';
import type { PlanShareEconomics } from '@/types/plan.types';
import { formatMinorAmount } from '@/utilities/billing.utility';
import { formatMicroUsd } from '@/utilities/credit.utility';

/** `4000` as the text an admin edits, `"40"`. Null or absent is blank. */
export function bpsToPercentText(bps: number | null | undefined): string {
  return bps === null || bps === undefined ? '' : String(bps / BASIS_POINTS_PER_PERCENT);
}

/** A typed percentage as basis points; `''` when blank, `NaN` when it is not a percentage. */
export function percentTextToBps(text: string): number | '' {
  const trimmed = text.trim();
  if (trimmed === '') {
    return '';
  }
  const [whole = '', fraction, ...rest] = trimmed.split('.');
  const isPercent =
    rest.length === 0 &&
    PERCENT_WHOLE_PATTERN.test(whole) &&
    (fraction === undefined || PERCENT_FRACTION_PATTERN.test(fraction));
  return isPercent ? Math.round(Number(trimmed) * BASIS_POINTS_PER_PERCENT) : Number.NaN;
}

function activePrice(
  prices: readonly AdminPlanPriceVersion[],
  interval: BillingInterval,
): AdminPlanPriceVersion | null {
  return prices.find((price) => price.isActive && price.billingInterval === interval) ?? null;
}

/**
 * What the shares being typed come to in money each month, and what the platform keeps if a customer
 * uses all of it. Before card and server costs.
 *
 * The limit is the share when one is typed, otherwise the plan's fixed ceiling, otherwise there is no
 * limit at all, which counts as losing money. `null` (show nothing) without a priced monthly version
 * or while a share is unreadable.
 */
export function buildPlanShareEconomics(
  prices: readonly AdminPlanPriceVersion[],
  creditPercentText: string,
  limitPercentText: string | null,
  fixedCeilingMicroUsdText: string,
  locale: string,
): PlanShareEconomics | null {
  const monthly = activePrice(prices, BillingInterval.MONTHLY);
  if (monthly === null || monthly.amountMinor <= 0) {
    return null;
  }
  const creditBps = percentTextToBps(creditPercentText);
  const limitBps = percentTextToBps(limitPercentText ?? '');
  if (creditBps === '' || Number.isNaN(creditBps) || Number.isNaN(limitBps)) {
    return null;
  }
  // Cents times basis points is exactly micro-USD: 1 cent is 10,000 micro-USD.
  const credit = monthly.amountMinor * creditBps;
  const ceilingText = fixedCeilingMicroUsdText.trim();
  const fixedCeiling = ceilingText === '' ? null : Number(ceilingText);
  const limit = limitBps === '' ? fixedCeiling : monthly.amountMinor * limitBps;
  const spend = credit + (limit ?? 0);
  const keepMonthly = monthly.amountMinor * MICRO_USD_PER_MINOR_UNIT - spend;
  const yearly = activePrice(prices, BillingInterval.YEARLY);
  const keepYearly =
    yearly === null
      ? null
      : Math.floor((yearly.amountMinor * MICRO_USD_PER_MINOR_UNIT) / MONTHS_PER_YEAR) - spend;
  return {
    price: formatMinorAmount(monthly.amountMinor, monthly.currency, locale),
    credit: formatMicroUsd(credit, locale),
    limit: limit === null ? null : formatMicroUsd(limit, locale),
    keepMonthly: formatMicroUsd(keepMonthly, locale),
    keepYearly: keepYearly === null ? null : formatMicroUsd(keepYearly, locale),
    losesMoney:
      limit === null ||
      creditBps + (limitBps === '' ? 0 : limitBps) > BASIS_POINTS_DENOMINATOR ||
      keepMonthly < 0 ||
      (keepYearly !== null && keepYearly < 0),
  };
}
