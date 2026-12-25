import type { ReactElement } from 'react';

import { Button } from '@/components/ui/button';
import { BILLING_INTERVAL_ORDER } from '@/constants/billing.constants';
import type { BillingIntervalToggleProps } from '@/types/billing-component.types';

export function BillingIntervalToggle({
  value,
  onChange,
  t,
}: BillingIntervalToggleProps): ReactElement {
  // Two columns on a phone: four long labels in one row are wider than the screen in some languages.
  return (
    <div
      className="border-border inline-grid max-w-full grid-cols-2 gap-1 rounded-lg border p-1 sm:inline-flex sm:gap-0"
      role="group"
      aria-label={t('billing.interval.toggleLabel')}
    >
      {BILLING_INTERVAL_ORDER.map((interval) => (
        <Button
          key={interval}
          type="button"
          size="sm"
          className="touch:min-h-11 h-auto min-h-9 min-w-0 whitespace-normal"
          variant={interval === value ? 'default' : 'ghost'}
          aria-pressed={interval === value}
          onClick={() => onChange(interval)}
        >
          {t(`billing.interval.${interval}`)}
        </Button>
      ))}
    </div>
  );
}
