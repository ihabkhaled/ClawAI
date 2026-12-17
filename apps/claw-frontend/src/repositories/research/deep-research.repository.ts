import { apiClient } from '@/services/shared/api-client';
import type {
  DeepResearchJobFullDetail,
  DeepResearchJobListResult,
} from '@/types/deep-research-jobs.types';
import type {
  DeepResearchAdminView,
  DeepResearchEligibility,
  DeepResearchJob,
  DeepResearchJobDetail,
  DeepResearchPlanLimit,
  DeepResearchSettings,
  StartDeepResearchRequest,
} from '@/types/deep-research.types';

const BASE = '/research/deep';
const jobPath = (jobId: string): string => `${BASE}/jobs/${encodeURIComponent(jobId)}`;

/** research-service `/research/deep`: the signed-in user's jobs, and the admin settings. */
export const deepResearchRepository = {
  async eligibility(): Promise<DeepResearchEligibility> {
    const response = await apiClient.get<DeepResearchEligibility>(`${BASE}/eligibility`);
    return response.data;
  },

  /** One page of the signed-in user's jobs; `params` holds only what was set. */
  async listPage(params: Record<string, string>): Promise<DeepResearchJobListResult> {
    const response = await apiClient.get<DeepResearchJobListResult>(`${BASE}/jobs`, params);
    return response.data;
  },

  async get(jobId: string): Promise<DeepResearchJobFullDetail> {
    const response = await apiClient.get<DeepResearchJobFullDetail>(jobPath(jobId));
    return response.data;
  },

  async start(body: StartDeepResearchRequest): Promise<DeepResearchJob> {
    const response = await apiClient.post<DeepResearchJob>(`${BASE}/jobs`, body);
    return response.data;
  },

  async cancel(jobId: string): Promise<DeepResearchJobDetail> {
    const response = await apiClient.post<DeepResearchJobDetail>(`${jobPath(jobId)}/cancel`);
    return response.data;
  },

  /** Removes the job and its texts; the server answers 404 for a job that is not the caller's. */
  async remove(jobId: string): Promise<void> {
    await apiClient.delete(jobPath(jobId));
  },

  async attachToChat(jobId: string, threadId: string): Promise<DeepResearchJobDetail> {
    const response = await apiClient.post<DeepResearchJobDetail>(`${jobPath(jobId)}/chat`, {
      threadId,
    });
    return response.data;
  },

  async adminView(): Promise<DeepResearchAdminView> {
    const response = await apiClient.get<DeepResearchAdminView>(`${BASE}/admin`);
    return response.data;
  },

  async updateSettings(body: Partial<DeepResearchSettings>): Promise<DeepResearchAdminView> {
    const response = await apiClient.patch<DeepResearchAdminView>(`${BASE}/admin`, body);
    return response.data;
  },

  async savePlan(planSlug: string, body: DeepResearchPlanLimit): Promise<DeepResearchAdminView> {
    const response = await apiClient.put<DeepResearchAdminView>(
      `${BASE}/admin/plans/${encodeURIComponent(planSlug)}`,
      body,
    );
    return response.data;
  },

  async removePlan(planSlug: string): Promise<void> {
    await apiClient.delete(`${BASE}/admin/plans/${encodeURIComponent(planSlug)}`);
  },
};
