import type { DeepResearchAllowanceLineProps } from '@/types/deep-research-jobs.types';
import { allowanceLineOf } from '@/utilities/deep-research-allowance.utility';

/** How many jobs are left this month, shown before the person decides to start one. */
export function DeepResearchAllowanceLine({
  t,
  allowance,
  locale,
}: DeepResearchAllowanceLineProps): React.ReactElement {
  const line = allowanceLineOf(allowance, locale);
  return (
    <p className="text-muted-foreground text-xs" data-testid="deep-allowance" role="status">
      {t(line.key, line.params)}
    </p>
  );
}
