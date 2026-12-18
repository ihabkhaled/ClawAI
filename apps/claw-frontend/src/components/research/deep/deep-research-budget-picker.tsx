import { DEEP_RESEARCH_BUDGET_STEP_MICRO_USD } from '@/constants/deep-research.constants';
import type { DeepResearchBudgetPickerProps } from '@/types/deep-research-jobs.types';
import { feePercentText } from '@/utilities/deep-research-budget.utility';
import { formatEstimatedUsd } from '@/utilities/research-governance.utility';

/**
 * The budget of one bought Deep research. The range and the start value come from the server's
 * terms (cut at the person's credit); the amount is held from credit, the job stops at it, and what
 * it does not use is refunded. One component for the page, the chat box and the billing card.
 */
export function DeepResearchBudgetPicker({
  t,
  locale,
  choice,
  value,
  onChange,
}: DeepResearchBudgetPickerProps): React.ReactElement {
  return (
    <div className="flex flex-col gap-2" data-testid="deep-research-budget">
      <div className="flex items-baseline justify-between gap-2">
        <label htmlFor="deep-research-budget-range" className="text-sm font-medium">
          {t('deepResearchJobs.budget.label')}
        </label>
        <bdi
          className="text-lg font-semibold tabular-nums"
          data-testid="deep-research-budget-value"
        >
          {formatEstimatedUsd(value, locale)}
        </bdi>
      </div>
      <input
        id="deep-research-budget-range"
        type="range"
        className="w-full"
        min={choice.minMicroUsd}
        max={choice.maxMicroUsd}
        step={DEEP_RESEARCH_BUDGET_STEP_MICRO_USD}
        value={value}
        onChange={(event) => onChange(Number(event.target.value))}
        data-testid="deep-research-budget-range"
      />
      <p className="text-muted-foreground text-xs">
        {t('deepResearchJobs.budget.range', {
          min: formatEstimatedUsd(choice.minMicroUsd, locale),
          max: formatEstimatedUsd(choice.maxMicroUsd, locale),
        })}
      </p>
      <p className="text-muted-foreground text-xs">
        {t('deepResearchJobs.budget.fee', { fee: feePercentText(choice.marginBps, locale) })}
      </p>
    </div>
  );
}
