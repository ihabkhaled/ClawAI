import type { DeepResearchRetentionLineProps } from '@/types/deep-research-jobs.types';
import { retentionLineOf } from '@/utilities/deep-research-quote.utility';

/** How long the report will be kept, said before the person pays. Draws nothing when unknown. */
export function DeepResearchRetentionLine({
  t,
  days,
}: DeepResearchRetentionLineProps): React.ReactElement | null {
  const line = retentionLineOf(days);
  return line === null ? null : (
    <p className="text-muted-foreground text-xs" data-testid="deep-research-retention">
      {t(line.key, line.params)}
    </p>
  );
}
