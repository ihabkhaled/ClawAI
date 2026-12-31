import { useLocalizedMoney } from '@/hooks/display-currency/use-localized-money';
import type {
  PlanCheckoutPriceProps,
  PlanCheckoutPriceView,
} from '@/types/billing-component.types';
import { buildChargeNotice, findPlanPrice, formatMinorAmount } from '@/utilities/billing.utility';

/** The price of a first purchase and what will be charged; null when the plan has no price to pay. */
export function usePlanCheckoutPrice({
  plan,
  interval,
  settlementCurrency,
  locale,
}: Omit<PlanCheckoutPriceProps, 't'>): PlanCheckoutPriceView | null {
  const price = findPlanPrice(plan, interval);
  const localized = useLocalizedMoney(price?.amountMinor ?? 0, price?.currency ?? 'USD');
  if (price === null || price.amountMinor <= 0) {
    return null;
  }
  return {
    text: localized.text,
    chargeNotice: buildChargeNotice(
      settlementCurrency,
      price.currency,
      formatMinorAmount(price.amountMinor, price.currency, locale),
    ),
  };
}
