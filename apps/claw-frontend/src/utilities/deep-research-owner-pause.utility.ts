import { DeepResearchJobStatus } from '@/enums/deep-research.enum';
import type {
  DeepResearchOwnerPauseJob,
  DeepResearchOwnerPauseRef,
} from '@/types/deep-research-owner-pause.types';

/** The owner's own pause as the server showed it; null when there is none, or a part of it cannot be read. */
export function deepOwnerPauseRefOf(
  job: DeepResearchOwnerPauseJob,
): DeepResearchOwnerPauseRef | null {
  const pauseId = job.pause?.pauseId;
  const revision = job.pause?.revision;
  return job.status === DeepResearchJobStatus.PAUSED_OWNER &&
    typeof pauseId === 'string' &&
    typeof revision === 'number'
    ? { pauseId, revision }
    : null;
}

/** Whether there is anything to show about the owner pause. */
export function hasDeepOwnerPause(job: DeepResearchOwnerPauseJob): boolean {
  return job.canPause === true || job.pauseRequested === true || deepOwnerPauseRefOf(job) !== null;
}
