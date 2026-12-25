import type { ReactElement } from 'react';

import { Input } from '@/components/ui/input';
import type { PlanShareFieldsProps } from '@/types/plan.types';

/** Credit share and money-limit share of the monthly price, with what they come to. */
export function PlanShareFields({
  state,
  fieldErrors,
  setField,
  economics,
  t,
}: PlanShareFieldsProps): ReactElement {
  return (
    <div className="grid grid-cols-1 gap-4">
      <div className="grid grid-cols-1 gap-2">
        <label htmlFor="plan-payg-credit-percent" className="text-sm font-medium">
          {t('adminPlans.form.paygCreditPercent')}
        </label>
        <Input
          id="plan-payg-credit-percent"
          type="text"
          inputMode="decimal"
          value={state.creditSharePercent}
          onChange={(e) => setField('creditSharePercent', e.target.value)}
          aria-invalid={fieldErrors.paygCreditPercentBps !== undefined}
          aria-describedby="plan-payg-credit-percent-help"
        />
        <p id="plan-payg-credit-percent-help" className="text-muted-foreground text-xs">
          {t('adminPlans.form.paygCreditPercentHelp')}
        </p>
        {fieldErrors.paygCreditPercentBps !== undefined ? (
          <p className="text-destructive text-xs">{t(fieldErrors.paygCreditPercentBps)}</p>
        ) : null}
      </div>

      {state.costLimitSharePercent === null ? null : (
        <div className="grid grid-cols-1 gap-2">
          <label htmlFor="plan-cost-limit-percent" className="text-sm font-medium">
            {t('adminPlans.form.costLimitPercent')}
          </label>
          <Input
            id="plan-cost-limit-percent"
            type="text"
            inputMode="decimal"
            value={state.costLimitSharePercent}
            onChange={(e) => setField('costLimitSharePercent', e.target.value)}
            aria-invalid={fieldErrors.costLimitPercentBps !== undefined}
            aria-describedby="plan-cost-limit-percent-help"
          />
          <p id="plan-cost-limit-percent-help" className="text-muted-foreground text-xs">
            {t('adminPlans.form.costLimitPercentHelp')}
          </p>
          {fieldErrors.costLimitPercentBps !== undefined ? (
            <p className="text-destructive text-xs">{t(fieldErrors.costLimitPercentBps)}</p>
          ) : null}
        </div>
      )}

      {economics === null ? null : (
        <div className="border-border grid grid-cols-1 gap-1 rounded-md border p-3 text-xs">
          <p className="text-foreground font-medium">
            {t('adminPlans.form.sharePreview', {
              price: economics.price,
              credit: economics.credit,
              limit: economics.limit ?? t('adminPlans.form.shareNoLimit'),
            })}
          </p>
          <p>{t('adminPlans.form.shareKeepMonthly', { amount: economics.keepMonthly })}</p>
          {economics.keepYearly === null ? null : (
            <p>{t('adminPlans.form.shareKeepYearly', { amount: economics.keepYearly })}</p>
          )}
          <p className="text-muted-foreground">{t('adminPlans.form.shareBeforeCosts')}</p>
          {economics.losesMoney ? (
            <p role="alert" className="text-destructive font-medium">
              {t('adminPlans.form.shareLossWarning')}
            </p>
          ) : null}
        </div>
      )}
    </div>
  );
}
