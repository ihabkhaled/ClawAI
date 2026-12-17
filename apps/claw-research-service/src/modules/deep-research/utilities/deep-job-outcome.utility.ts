import { DeepResearchJobOutcome } from '../../metrics/enums/research-metric-outcome.enum';
import { ResearchJobStatus } from '../../../generated/prisma';

/** The metric label of a job's end status (K3). */
export function outcomeOf(status: ResearchJobStatus): DeepResearchJobOutcome {
  switch (status) {
    case ResearchJobStatus.COMPLETED:
      return DeepResearchJobOutcome.COMPLETED;
    case ResearchJobStatus.COMPLETED_PARTIAL:
      return DeepResearchJobOutcome.PARTIAL;
    case ResearchJobStatus.CANCELLED:
      return DeepResearchJobOutcome.CANCELLED;
    default:
      return DeepResearchJobOutcome.FAILED;
  }
}
