import { Trash2 } from 'lucide-react';

import { ResearchNumberField } from '@/components/research/governance/research-number-field';
import { Button } from '@/components/ui/button';
import {
  DEEP_RESEARCH_PLAN_BOUNDS,
  DEEP_RESEARCH_PLAN_LABEL_KEYS,
} from '@/constants/deep-research.constants';
import { DeepResearchPlanField } from '@/enums/deep-research.enum';
import type { DeepResearchAdminPlanRowProps } from '@/types/deep-research.types';
import { outOfRangeMessage } from '@/utilities/deep-research-bounds.utility';

/** One plan's monthly jobs, per-job caps and optional money cap. 0 jobs = off. */
export function DeepResearchAdminPlanRow({
  controller,
  row,
}: DeepResearchAdminPlanRowProps): React.ReactElement {
  const { t } = controller;
  return (
    <li
      className="grid grid-cols-1 gap-3 rounded border p-3 sm:grid-cols-2 lg:grid-cols-3"
      data-testid={`deep-plan-row-${row.planSlug}`}
    >
      <p className="min-w-0 text-sm font-medium break-words sm:col-span-2 lg:col-span-3" dir="auto">
        {row.planName}
      </p>
      {Object.values(DeepResearchPlanField).map((field) => (
        <ResearchNumberField
          key={field}
          id={`deep-plan-${row.planSlug}-${field}`}
          label={t(DEEP_RESEARCH_PLAN_LABEL_KEYS[field])}
          value={row.draft[field]}
          min={DEEP_RESEARCH_PLAN_BOUNDS[field][0]}
          max={DEEP_RESEARCH_PLAN_BOUNDS[field][1]}
          error={outOfRangeMessage(row.draft[field], DEEP_RESEARCH_PLAN_BOUNDS[field], t)}
          onChange={(value) => controller.changePlan(row.planSlug, { [field]: value })}
        />
      ))}
      <ResearchNumberField
        id={`deep-plan-${row.planSlug}-cost`}
        label={t('deepResearch.admin.maxCost')}
        value={row.draft.maxCostUsd}
        step="0.01"
        min={0}
        onChange={(maxCostUsd) => controller.changePlan(row.planSlug, { maxCostUsd })}
      />
      <div className="flex items-end gap-2">
        <Button
          data-testid={`deep-plan-${row.planSlug}-save`}
          disabled={!row.isDirty || controller.isSaving}
          onClick={() => controller.savePlan(row.planSlug)}
        >
          {t('common.save')}
        </Button>
        <Button
          variant="ghost"
          size="icon"
          aria-label={t('deepResearch.admin.removePlan', { plan: row.planName })}
          onClick={() => controller.removePlan(row.planSlug)}
        >
          <Trash2 className="size-4" aria-hidden="true" />
        </Button>
      </div>
    </li>
  );
}
