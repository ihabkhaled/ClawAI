import { Badge } from '@/components/ui/badge';
import type { DeepResearchStatusBadgeProps } from '@/types/deep-research-jobs.types';
import {
  deepStatusBadgeVariant,
  deepStatusLabelKey,
  isDeepJobOver,
} from '@/utilities/deep-research-status.utility';

/** The job's state as words (never colour alone); a job asked to stop says so until it has stopped. */
export function DeepResearchStatusBadge({
  t,
  status,
  cancelRequested,
  testId,
}: DeepResearchStatusBadgeProps): React.ReactElement {
  return (
    <Badge variant={deepStatusBadgeVariant(status)} data-testid={testId}>
      {t(
        cancelRequested && !isDeepJobOver({ status })
          ? 'deepResearch.actions.cancelling'
          : deepStatusLabelKey(status),
      )}
    </Badge>
  );
}
