import type { ReactElement } from 'react';

import { ModelPicker } from '@/components/chat/model-picker';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  AFFORDABILITY_CLASSES,
  AFFORDABILITY_MODE_LABEL_KEYS,
} from '@/constants/plan-affordability.constants';
import { AffordabilityOverrideMode } from '@/enums';
import type { PlanAffordabilityCardProps } from '@/types/plan-affordability.types';
import { formatMicroUsd } from '@/utilities/credit.utility';
import { decodeModelValue } from '@/utilities/model-selector.utility';
import {
  affordabilityModelKey,
  overrideModeOf,
  withOverride,
} from '@/utilities/plan-affordability.utility';

export function PlanAffordabilityCard({
  plan,
  neededTokens,
  groups,
  isLoadingModels,
  isSaving,
  onSave,
  locale,
  t,
}: PlanAffordabilityCardProps): ReactElement {
  const set = (entry: string, mode: AffordabilityOverrideMode): void =>
    onSave(plan.planId, withOverride(plan, entry, mode));
  const models = [...plan.show, ...plan.hide].filter((entry) => entry.includes('/'));

  return (
    <Card data-testid={`plan-affordability-${plan.slug}`}>
      <CardHeader>
        <CardTitle>{plan.name}</CardTitle>
        <p className="text-muted-foreground text-sm">
          {plan.monthlyBudgetMicroUsd === null
            ? t('planAffordability.noLimit')
            : t('planAffordability.budget', {
                amount: formatMicroUsd(plan.monthlyBudgetMicroUsd, locale),
              })}
        </p>
        {plan.isTopPlan ? <p className="text-sm">{t('planAffordability.topPlan')}</p> : null}
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <div className="flex flex-wrap gap-3">
          {AFFORDABILITY_CLASSES.map((costClass) => (
            <label key={costClass} className="flex min-w-0 flex-col gap-1 text-xs">
              <span>{costClass}</span>
              <Select
                value={overrideModeOf(plan, costClass)}
                disabled={isSaving}
                onValueChange={(value) => set(costClass, value as AffordabilityOverrideMode)}
              >
                <SelectTrigger className="touch:min-h-11 w-40">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {Object.values(AffordabilityOverrideMode).map((mode) => (
                    <SelectItem key={mode} value={mode}>
                      {t(AFFORDABILITY_MODE_LABEL_KEYS[mode])}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </label>
          ))}
        </div>

        <section className="flex flex-col gap-2">
          <h3 className="text-sm font-semibold">
            {t('planAffordability.hiddenTitle', { count: plan.hidden.length })}
          </h3>
          {plan.hidden.length === 0 ? (
            <p className="text-muted-foreground text-sm">{t('planAffordability.noneHidden')}</p>
          ) : (
            <ul className="flex max-h-64 flex-col gap-1 overflow-y-auto">
              {plan.hidden.map((entry) => (
                <li
                  key={`${entry.provider}/${entry.model}`}
                  className="flex min-w-0 flex-wrap items-center justify-between gap-2 text-sm"
                >
                  <span className="min-w-0 break-all">
                    {entry.provider} / {entry.model}
                  </span>
                  <span className="text-muted-foreground text-xs">
                    {entry.affordableTokens === null
                      ? t('planAffordability.hiddenByAdmin')
                      : t('planAffordability.buys', {
                          tokens: entry.affordableTokens.toLocaleString(locale),
                          needed: neededTokens.toLocaleString(locale),
                        })}
                  </span>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="touch:min-h-11"
                    disabled={isSaving}
                    onClick={() =>
                      set(
                        affordabilityModelKey(entry.provider, entry.model),
                        AffordabilityOverrideMode.SHOW,
                      )
                    }
                  >
                    {t('planAffordability.alwaysShow')}
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </section>

        <div className="w-full sm:max-w-sm">
          <ModelPicker
            id={`affordability-hide-${plan.slug}`}
            groups={groups}
            value={null}
            disabled={isSaving}
            onChange={(value) => {
              const picked = value === null ? null : decodeModelValue(value);
              if (picked !== null) {
                set(
                  affordabilityModelKey(picked.provider, picked.model),
                  AffordabilityOverrideMode.HIDE,
                );
              }
            }}
            isLoading={isLoadingModels}
            ariaLabel={t('planAffordability.alwaysHide')}
            placeholder={t('planAffordability.alwaysHide')}
            loadingPlaceholder={t('chat.modelSelector.loading')}
            emptyPlaceholder={t('chat.modelSelector.empty')}
            searchPlaceholder={t('chat.modelSelector.search')}
            noResultsLabel={t('chat.modelSelector.noResults')}
            triggerClassName="touch:min-h-11"
          />
        </div>

        {models.length === 0 ? null : (
          <section className="flex flex-col gap-1">
            <h3 className="text-sm font-semibold">{t('planAffordability.overridesTitle')}</h3>
            {models.map((entry) => (
              <div key={entry} className="flex flex-wrap items-center gap-2 text-sm">
                <span className="min-w-0 break-all">{entry}</span>
                <span className="text-muted-foreground text-xs">
                  {t(AFFORDABILITY_MODE_LABEL_KEYS[overrideModeOf(plan, entry)])}
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="touch:min-h-11"
                  disabled={isSaving}
                  onClick={() => set(entry, AffordabilityOverrideMode.AUTOMATIC)}
                >
                  {t('planAffordability.remove')}
                </Button>
              </div>
            ))}
          </section>
        )}
      </CardContent>
    </Card>
  );
}
