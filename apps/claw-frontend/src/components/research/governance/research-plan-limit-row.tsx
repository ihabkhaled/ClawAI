import { Trash2 } from 'lucide-react';

import { ResearchNumberField } from '@/components/research/governance/research-number-field';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { RESEARCH_PLAN_DEPTHS } from '@/constants/research-governance.constants';
import type { ResearchPlanLimitRowProps } from '@/types/research-governance.types';

/** One plan's deepest level, monthly deep runs, media minutes and optional money budget. */
export function ResearchPlanLimitRow({
  t,
  row,
  onChange,
  onSave,
  onRemove,
}: ResearchPlanLimitRowProps): React.ReactElement {
  const depthId = `research-plan-${row.planSlug}-depth`;
  return (
    <li
      className="grid grid-cols-1 gap-3 rounded border p-3 sm:grid-cols-2 lg:grid-cols-3 lg:items-end xl:grid-cols-[1fr_1fr_1fr_1fr_1fr_auto]"
      data-testid={`research-plan-row-${row.planSlug}`}
    >
      <p className="min-w-0 text-sm font-medium break-words" dir="auto">
        {row.planName}
      </p>
      <div className="flex min-w-0 flex-col gap-1">
        <label htmlFor={depthId} className="text-muted-foreground text-xs">
          {t('researchGovernance.plans.maxDepth')}
        </label>
        <Select
          name={depthId}
          value={String(row.draft.maxDepth)}
          onValueChange={(value) => onChange(row.planSlug, { maxDepth: Number(value) })}
        >
          <SelectTrigger id={depthId} data-testid={depthId}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {RESEARCH_PLAN_DEPTHS.map((depth) => (
              <SelectItem key={depth} value={String(depth)}>
                {t('researchGovernance.levelName', { level: depth })}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <ResearchNumberField
        id={`research-plan-${row.planSlug}-deep-runs`}
        label={t('researchGovernance.plans.deepRuns')}
        value={row.draft.deepRuns}
        min={0}
        onChange={(deepRuns) => onChange(row.planSlug, { deepRuns })}
      />
      {row.draft.mediaMinutes === undefined ? null : (
        <ResearchNumberField
          id={`research-plan-${row.planSlug}-media-minutes`}
          label={t('researchGovernance.plans.mediaMinutes')}
          value={row.draft.mediaMinutes}
          min={0}
          onChange={(mediaMinutes) => onChange(row.planSlug, { mediaMinutes })}
        />
      )}
      <ResearchNumberField
        id={`research-plan-${row.planSlug}-budget`}
        label={t('researchGovernance.plans.budget')}
        value={row.draft.budget}
        step="0.01"
        min={0}
        onChange={(budget) => onChange(row.planSlug, { budget })}
      />
      <div className="flex items-center gap-2">
        <Button
          data-testid={`research-plan-${row.planSlug}-save`}
          onClick={() => onSave(row.planSlug)}
          disabled={!row.isDirty || row.isSaving}
        >
          {row.isSaving ? t('researchGovernance.saving') : t('common.save')}
        </Button>
        <Button
          variant="ghost"
          size="icon"
          aria-label={t('researchGovernance.plans.remove', { plan: row.planName })}
          onClick={() => onRemove(row.planSlug)}
        >
          <Trash2 className="size-4" aria-hidden="true" />
        </Button>
      </div>
    </li>
  );
}
