import { apiClient } from '@/services/shared/api-client';
import type { DeepResearchOwnerPauseRef } from '@/types/deep-research-owner-pause.types';

const jobPath = (jobId: string): string => `/research/deep/jobs/${encodeURIComponent(jobId)}`;

/** research-service: the owner pausing, resuming and finishing their own job. */
export const deepResearchOwnerPauseRepository = {
  async pause(jobId: string): Promise<void> {
    await apiClient.post(`${jobPath(jobId)}/pause`);
  },

  async resume(jobId: string, ref: DeepResearchOwnerPauseRef): Promise<void> {
    await apiClient.post(`${jobPath(jobId)}/resume`, ref);
  },

  /** Writes the report from what was found, from the pause the person saw. */
  async finish(jobId: string, ref: DeepResearchOwnerPauseRef): Promise<void> {
    await apiClient.post(`${jobPath(jobId)}/finish`, ref);
  },
};
