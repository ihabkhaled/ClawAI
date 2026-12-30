import { Badge } from '@/components/ui/badge';
import type { DeepResearchStatusBadgeProps } from '@/types/deep-research-jobs.types';
import {
  deepStatusBadgeVariant,
  deepStatusLabelKey,
} from '@/utilities/deep-research-status.utility';

/** The job's state as words (never colour alone). */
export function DeepResearchStatusBadge({
  t,
  status,
  testId,
}: DeepResearchStatusBadgeProps): React.ReactElement {
  return (
    <Badge variant={deepStatusBadgeVariant(status)} data-testid={testId}>
      {t(deepStatusLabelKey(status))}
    </Badge>
  );
}
