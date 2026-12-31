import { apiClient } from '@/services/shared/api-client';
import type {
  DeepResearchOwnerPauseRef,
  DeepResearchRedirectRequest,
} from '@/types/deep-research-owner-pause.types';

const jobPath = (jobId: string): string => `/research/deep/jobs/${encodeURIComponent(jobId)}`;

/** research-service: the owner pausing, resuming and finishing their own job. */
export const deepResearchOwnerPauseRepository = {
  async pause(jobId: string): Promise<void> {
    await apiClient.post(`${jobPath(jobId)}/pause`);
  },

  /** Goes on as planned, or with a new focus for the rest. */
  async resume(
    jobId: string,
    ref: DeepResearchOwnerPauseRef,
    redirect?: DeepResearchRedirectRequest,
  ): Promise<void> {
    await apiClient.post(`${jobPath(jobId)}/resume`, { ...ref, ...redirect });
  },

  /** Writes the report from what was found, from the pause the person saw. */
  async finish(jobId: string, ref: DeepResearchOwnerPauseRef): Promise<void> {
    await apiClient.post(`${jobPath(jobId)}/finish`, ref);
  },
};
