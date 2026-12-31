import { DeepResearchJobSize } from '@claw/shared-types';
import type { ReactElement } from 'react';

import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  PLAN_DEEP_RESEARCH_JOBS_LIMIT,
  PLAN_DEEP_RESEARCH_RETENTION_LIMIT,
} from '@/constants/plan.constants';
import type { PlanDeepResearchFieldsProps } from '@/types/plan.types';
import { toDeepResearchJobSize } from '@/utilities/deep-research-plan-line.utility';

import { PlanNullableLimitField } from './plan-nullable-limit-field';

/** Per plan: how many Deep research jobs a month it includes, and how much work one job may do. */
export function PlanDeepResearchFields({
  state,
  fieldErrors,
  setField,
  sizeFacts = null,
  t,
}: PlanDeepResearchFieldsProps): ReactElement {
  const error = fieldErrors.deepResearchJobsPerMonth;
  const priceError = fieldErrors.deepResearchOveragePriceMicroUsd;
  const meaning = sizeFacts?.[state.deepResearchJobSize] ?? null;
  const costError = fieldErrors.deepResearchMaxCostMicroUsdPerJob;
  const retentionError = fieldErrors.deepResearchRetentionDays;
  return (
    <fieldset
      className="border-border grid grid-cols-1 gap-3 rounded-lg border p-3"
      data-testid="plan-deep-research"
    >
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <PlanNullableLimitField
          id="plan-deep-research-jobs-month"
          label={t('deepResearchPlan.admin.jobsPerMonth')}
          value={state.deepResearchJobsPerMonth}
          max={PLAN_DEEP_RESEARCH_JOBS_LIMIT}
          onChange={(next) => setField('deepResearchJobsPerMonth', next)}
          unlimitedLabel={t('featureAccess.admin.noCap')}
          placeholder={t('adminPlans.form.unlimitedPlaceholder')}
        />
        <div className="grid grid-cols-1 gap-2">
          <label htmlFor="plan-deep-research-size" className="text-sm font-medium">
            {t('deepResearchPlan.admin.jobSize')}
          </label>
          <Select
            value={state.deepResearchJobSize}
            onValueChange={(next) =>
              setField(
                'deepResearchJobSize',
                toDeepResearchJobSize(next, state.deepResearchJobSize),
              )
            }
          >
            <SelectTrigger id="plan-deep-research-size" className="touch:min-h-11">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={DeepResearchJobSize.STANDARD}>
                {t('deepResearchPlan.admin.sizeStandard')}
              </SelectItem>
              <SelectItem value={DeepResearchJobSize.LARGE}>
                {t('deepResearchPlan.admin.sizeLarge')}
              </SelectItem>
            </SelectContent>
          </Select>
          <p className="text-muted-foreground text-xs" data-testid="plan-deep-research-size-means">
            {meaning === null
              ? t('deepResearchPlan.admin.sizeMeansUnknown')
              : t('deepResearchPlan.admin.sizeMeans', meaning)}
          </p>
        </div>
      </div>
      <div className="grid grid-cols-1 gap-2 sm:max-w-xs">
        <label htmlFor="plan-deep-research-price" className="text-sm font-medium">
          {t('deepResearchPlan.admin.priceLabel')}
        </label>
        <Input
          id="plan-deep-research-price"
          type="text"
          inputMode="decimal"
          value={state.deepResearchOveragePriceUsd}
          placeholder={t('deepResearchPlan.admin.pricePlaceholder')}
          onChange={(event) => setField('deepResearchOveragePriceUsd', event.target.value)}
          aria-invalid={priceError !== undefined}
          aria-describedby="plan-deep-research-price-help"
        />
        <p id="plan-deep-research-price-help" className="text-muted-foreground text-xs">
          {t('deepResearchPlan.admin.priceHelp')}
        </p>
        {priceError === undefined ? null : (
          <p className="text-destructive text-xs" role="alert">
            {t(priceError)}
          </p>
        )}
      </div>
      <div className="grid grid-cols-1 gap-2 sm:max-w-xs">
        <label htmlFor="plan-deep-research-max-cost" className="text-sm font-medium">
          {t('deepResearchPlan.admin.maxCostPerJob')}
        </label>
        <Input
          id="plan-deep-research-max-cost"
          type="number"
          inputMode="decimal"
          min={0}
          step="0.01"
          dir="ltr"
          value={state.deepResearchMaxCostPerJob}
          onChange={(event) => setField('deepResearchMaxCostPerJob', event.target.value)}
        />
        <p className="text-muted-foreground text-xs">{t('deepResearchPlan.admin.maxCostHelp')}</p>
        {costError === undefined ? null : (
          <p className="text-destructive text-xs" role="alert">
            {t(costError)}
          </p>
        )}
      </div>
      <div className="touch:min-h-11 flex items-center gap-2">
        <Checkbox
          id="plan-deep-research-allowed"
          checked={state.deepResearchStartAllowed === true}
          onCheckedChange={(checked) => setField('deepResearchStartAllowed', checked === true)}
        />
        <label htmlFor="plan-deep-research-allowed" className="touch:py-3 text-sm font-medium">
          {t('deepResearchPlan.admin.startAllowed')}
        </label>
      </div>
      <p className="text-muted-foreground text-xs">
        {t('deepResearchPlan.admin.startAllowedHelp')}
      </p>
      <div className="grid grid-cols-1 gap-2 sm:max-w-xs">
        <label htmlFor="plan-deep-research-retention" className="text-sm font-medium">
          {t('deepResearchPlan.admin.retentionDays')}
        </label>
        <Input
          id="plan-deep-research-retention"
          type="number"
          inputMode="numeric"
          min={0}
          max={PLAN_DEEP_RESEARCH_RETENTION_LIMIT}
          step={1}
          dir="ltr"
          value={state.deepResearchRetentionDays}
          onChange={(event) => setField('deepResearchRetentionDays', event.target.value)}
          aria-invalid={retentionError !== undefined}
          aria-describedby="plan-deep-research-retention-help"
        />
        <p id="plan-deep-research-retention-help" className="text-muted-foreground text-xs">
          {t(
            state.deepResearchRetentionDays === '0'
              ? 'deepResearchPlan.admin.retentionForever'
              : 'deepResearchPlan.admin.retentionHelp',
          )}
        </p>
        {retentionError === undefined ? null : (
          <p className="text-destructive text-xs" role="alert">
            {t(retentionError)}
          </p>
        )}
      </div>
      <p className="text-muted-foreground text-xs">{t('deepResearchPlan.admin.help')}</p>
      {error === undefined ? null : (
        <p className="text-destructive text-xs" role="alert">
          {t(error)}
        </p>
      )}
    </fieldset>
  );
}
