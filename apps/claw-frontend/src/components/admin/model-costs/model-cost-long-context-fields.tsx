import type { ReactElement } from 'react';

import { Input } from '@/components/ui/input';
import { MODEL_COST_LONG_CONTEXT_FIELDS } from '@/constants/model-cost.constants';
import type { ModelCostLongContextFieldsProps } from '@/types/model-cost.types';

/** The long-prompt tier: over the threshold the whole request bills at these rates. */
export function ModelCostLongContextFields({
  state,
  errors,
  onChange,
  t,
}: ModelCostLongContextFieldsProps): ReactElement {
  return (
    <fieldset
      className="border-border grid grid-cols-1 gap-3 rounded-md border p-3"
      data-testid="model-cost-long-context"
    >
      <legend className="px-1 text-sm font-semibold">{t('featureAccess.longContext.title')}</legend>
      <p className="text-muted-foreground text-xs">{t('featureAccess.longContext.help')}</p>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {MODEL_COST_LONG_CONTEXT_FIELDS.map((entry) => (
          <div key={entry.field} className="grid grid-cols-1 gap-1">
            <label className="text-sm font-medium" htmlFor={`model-cost-long-${entry.field}`}>
              {t(entry.labelKey)}
            </label>
            <Input
              id={`model-cost-long-${entry.field}`}
              inputMode="decimal"
              dir="ltr"
              value={state[entry.field]}
              aria-invalid={errors[entry.field] !== null}
              onChange={(event) => onChange(entry.field, event.target.value)}
            />
            {errors[entry.field] === null ? null : (
              <p className="text-destructive text-xs" role="alert">
                {errors[entry.field]}
              </p>
            )}
          </div>
        ))}
      </div>
    </fieldset>
  );
}
