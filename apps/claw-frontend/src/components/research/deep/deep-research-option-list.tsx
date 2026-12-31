import { Checkbox } from '@/components/ui/checkbox';
import { DEEP_RESEARCH_PRICE_LINE_KEYS } from '@/constants/deep-research-money.constants';
import type { DeepResearchOptionListProps } from '@/types/deep-research-jobs.types';
import { formatEstimatedUsd } from '@/utilities/research-governance.utility';

/** The optional extras of a bought job, each with its price. Paid inside the budget. */
export function DeepResearchOptionList({
  t,
  locale,
  options,
}: DeepResearchOptionListProps): React.ReactElement {
  return (
    <fieldset className="flex flex-col gap-2" data-testid="deep-research-options">
      <legend className="mb-2 text-sm font-medium">{t('deepResearchJobs.budget.options')}</legend>
      {options.rows.map((row) => (
        <label key={row.key} className="flex items-center gap-2 text-sm">
          <Checkbox
            checked={row.checked}
            disabled={row.disabled}
            onCheckedChange={() => options.toggle(row.key)}
            data-testid={`deep-research-option-${row.key}`}
          />
          <span className="flex-1">{t(DEEP_RESEARCH_PRICE_LINE_KEYS[row.key])}</span>
          <bdi className="tabular-nums">{formatEstimatedUsd(row.priceMicroUsd, locale)}</bdi>
        </label>
      ))}
    </fieldset>
  );
}
