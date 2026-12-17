import { Badge } from '@/components/ui/badge';
import {
  DEEP_RESEARCH_STATUS_LABEL_KEYS,
  DEEP_RESEARCH_STATUS_BADGE_VARIANTS,
} from '@/constants/deep-research-jobs.constants';
import type { DeepResearchStatusBadgeProps } from '@/types/deep-research-jobs.types';

/** The job's state as words (never colour alone). */
export function DeepResearchStatusBadge({
  t,
  status,
  testId,
}: DeepResearchStatusBadgeProps): React.ReactElement {
  return (
    <Badge variant={DEEP_RESEARCH_STATUS_BADGE_VARIANTS[status]} data-testid={testId}>
      {t(DEEP_RESEARCH_STATUS_LABEL_KEYS[status])}
    </Badge>
  );
}
