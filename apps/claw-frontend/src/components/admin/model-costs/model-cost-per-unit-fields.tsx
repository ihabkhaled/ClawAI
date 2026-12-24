import type { ReactElement } from 'react';

import { Input } from '@/components/ui/input';
import { MODEL_COST_PER_UNIT_FIELDS } from '@/constants/model-cost-per-unit.constants';
import type { ModelCostPerUnitFieldsProps } from '@/types/model-cost.types';

/** Prices for models that bill by the picture, second, character, search or tool call. */
export function ModelCostPerUnitFields({
  state,
  errors,
  onChange,
  t,
}: ModelCostPerUnitFieldsProps): ReactElement {
  return (
    <fieldset
      className="border-border grid grid-cols-1 gap-3 rounded-md border p-3"
      data-testid="model-cost-per-unit"
    >
      <legend className="px-1 text-sm font-semibold">{t('adminModelCosts.perUnit.title')}</legend>
      <p className="text-muted-foreground text-xs">{t('adminModelCosts.perUnit.help')}</p>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {MODEL_COST_PER_UNIT_FIELDS.map((entry) => (
          <div key={entry.field} className="grid grid-cols-1 gap-1">
            <label className="text-sm font-medium" htmlFor={`model-cost-unit-${entry.field}`}>
              {t(entry.labelKey)}
            </label>
            <Input
              id={`model-cost-unit-${entry.field}`}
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
