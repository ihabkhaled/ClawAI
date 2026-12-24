import type { ReactElement } from 'react';

import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import {
  PLAN_FILE_CAP_FIELDS,
  PLAN_FILE_CAP_UNLIMITED,
  PLAN_FILES_PER_DAY_LIMIT,
} from '@/constants/plan.constants';
import type { PlanFeatureAccessFieldsProps } from '@/types/plan.types';

/** Files per day: AI-written ones, and conversions and edits. Blank is the platform default, not "no limit". */
export function PlanFileAllowanceFields({
  state,
  fieldErrors,
  setField,
  t,
}: PlanFeatureAccessFieldsProps): ReactElement {
  return (
    <fieldset
      className="border-border grid grid-cols-1 gap-3 rounded-lg border p-3 sm:grid-cols-2"
      data-testid="plan-file-allowance"
    >
      {PLAN_FILE_CAP_FIELDS.map((field) => {
        const unlimited = state[field] === PLAN_FILE_CAP_UNLIMITED;
        const error = fieldErrors[field];
        return (
          <div key={field} className="grid grid-cols-1 content-start gap-2">
            <label htmlFor={`plan-${field}`} className="text-sm font-medium">
              {t(`adminPlans.form.${field}`)}
            </label>
            <Input
              id={`plan-${field}`}
              type="number"
              inputMode="numeric"
              min={0}
              max={PLAN_FILES_PER_DAY_LIMIT}
              value={unlimited ? '' : state[field]}
              onChange={(event) => setField(field, event.target.value)}
              aria-invalid={error !== undefined}
              aria-describedby={`plan-${field}-help`}
            />
            <div className="touch:min-h-11 flex items-center gap-2">
              <Checkbox
                id={`plan-${field}-unlimited`}
                checked={unlimited}
                onCheckedChange={(checked) =>
                  setField(field, checked === true ? PLAN_FILE_CAP_UNLIMITED : '0')
                }
              />
              <label
                htmlFor={`plan-${field}-unlimited`}
                className="text-muted-foreground touch:py-3 text-xs"
              >
                {t('adminPlans.form.unlimitedPlaceholder')}
              </label>
            </div>
            <p id={`plan-${field}-help`} className="text-muted-foreground text-xs">
              {t('adminPlans.form.filesPerDayHint')}
            </p>
            {error === undefined ? null : (
              <p className="text-destructive text-xs" role="alert">
                {t(error)}
              </p>
            )}
          </div>
        );
      })}
    </fieldset>
  );
}
