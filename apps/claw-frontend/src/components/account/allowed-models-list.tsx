'use client';

import type { ReactElement } from 'react';

import type { AllowedModelsListProps } from '@/types';
import { summarizeModelAccess } from '@/utilities/model-access-summary.utility';

export function AllowedModelsList({
  models,
  accessMode,
  costClasses = [],
  hiddenModels = [],
  t,
  locale,
}: AllowedModelsListProps): ReactElement {
  const summary = summarizeModelAccess({
    accessMode,
    costClasses,
    hiddenModels,
    hasListedModels: models.length > 0,
  });

  if (summary.messageKey !== null) {
    return (
      <div className="grid grid-cols-1 gap-2">
        <p className="text-muted-foreground text-sm">{t(summary.messageKey)}</p>
        {summary.costClasses.length === 0 ? null : (
          <ul className="flex flex-wrap gap-2">
            {summary.costClasses.map((costClass) => (
              <li
                key={costClass}
                className="border-border rounded-full border px-2 py-0.5 text-xs font-medium"
              >
                {t(`adminPlans.modelAccess.costClass.${costClass}`)}
              </li>
            ))}
          </ul>
        )}
      </div>
    );
  }

  return (
    <ul className="grid grid-cols-1 gap-2">
      {models.map((model) => (
        <li
          key={`${model.provider}/${model.model}`}
          className="border-border flex flex-wrap items-center gap-2 rounded-lg border p-2 text-sm"
        >
          <code className="bg-muted rounded px-1.5 py-0.5 text-xs">{model.provider}</code>
          <span className="font-medium">{model.model}</span>
          {model.allowAsPrimary ? (
            <span className="border-border text-muted-foreground rounded-full border px-2 py-0.5 text-xs">
              {t('userPlan.modelPrimary')}
            </span>
          ) : null}
          {model.allowInCompare ? (
            <span className="border-border text-muted-foreground rounded-full border px-2 py-0.5 text-xs">
              {t('userPlan.modelCompare')}
            </span>
          ) : null}
          {model.dailyTokenLimitOverride !== null ? (
            <span className="text-muted-foreground ml-auto text-xs">
              {t('userPlan.modelOverride', {
                limit: model.dailyTokenLimitOverride.toLocaleString(locale),
              })}
            </span>
          ) : null}
        </li>
      ))}
    </ul>
  );
}
