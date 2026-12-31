import type { ReactElement } from 'react';

import { usePlanCheckoutPrice } from '@/hooks/billing/use-plan-checkout-price';
import type { PlanCheckoutPriceProps } from '@/types/billing-component.types';

/** What a first purchase costs, shown before it is confirmed. A plan change shows its quote instead. */
export function PlanCheckoutPrice({
  plan,
  interval,
  settlementCurrency,
  t,
  locale,
}: PlanCheckoutPriceProps): ReactElement | null {
  const price = usePlanCheckoutPrice({ plan, interval, settlementCurrency, locale });
  if (price === null) {
    return null;
  }
  return (
    <div className="border-border grid grid-cols-1 gap-1 rounded-lg border p-3 text-sm">
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-muted-foreground">{t(`billing.interval.${interval}`)}</span>
        <span className="text-lg font-semibold">{price.text}</span>
      </div>
      {price.chargeNotice === null ? null : (
        <p className="text-muted-foreground text-xs">
          {t(price.chargeNotice.key, price.chargeNotice.params)}
        </p>
      )}
    </div>
  );
}
