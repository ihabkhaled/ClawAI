import type {
  HighlightAdminJobListResponse,
  HighlightAdminSourceFetchTestResult,
  HighlightAdminSourceFetchUpdateRequest,
  HighlightAdminSourceFetchView,
  HighlightAdminOverview,
  HighlightAdminPolicyUpdateRequest,
  HighlightAdminPolicyView,
  HighlightAdminUserUsage,
  HighlightAdminTiktokAppUpdateRequest,
  HighlightAdminTiktokAppView,
  HighlightAdminYoutubeAppUpdateRequest,
  HighlightAdminYoutubeAppView,
} from '@claw/shared-types';

import { HIGHLIGHT_API } from '@/constants/highlight.constants';
import { apiClient } from '@/services/shared/api-client';

/** Highlight Studio admin API (ADMIN_HIGHLIGHTS_MANAGE). */
export const highlightAdminRepository = {
  async getOverview(): Promise<HighlightAdminOverview> {
    const response = await apiClient.get<HighlightAdminOverview>(HIGHLIGHT_API.ADMIN_OVERVIEW);
    return response.data;
  },

  async listJobs(cursor: string | null, limit: number): Promise<HighlightAdminJobListResponse> {
    const response = await apiClient.get<HighlightAdminJobListResponse>(HIGHLIGHT_API.ADMIN_JOBS, {
      limit: String(limit),
      ...(cursor === null ? {} : { cursor }),
    });
    return response.data;
  },

  async stopJob(jobId: string): Promise<void> {
    await apiClient.post<unknown>(HIGHLIGHT_API.ADMIN_JOB_STOP(jobId), {});
  },

  async getPolicy(): Promise<HighlightAdminPolicyView> {
    const response = await apiClient.get<HighlightAdminPolicyView>(HIGHLIGHT_API.ADMIN_POLICY);
    return response.data;
  },

  async savePolicy(input: HighlightAdminPolicyUpdateRequest): Promise<void> {
    await apiClient.put<unknown>(HIGHLIGHT_API.ADMIN_POLICY, input);
  },

  async rollbackPolicy(version: number): Promise<void> {
    await apiClient.post<unknown>(HIGHLIGHT_API.ADMIN_POLICY_ROLLBACK, { version });
  },

  async getUserUsage(userId: string): Promise<HighlightAdminUserUsage> {
    const response = await apiClient.get<HighlightAdminUserUsage>(
      HIGHLIGHT_API.ADMIN_USER_USAGE(userId),
    );
    return response.data;
  },

  async getYoutubeApp(): Promise<HighlightAdminYoutubeAppView> {
    const response = await apiClient.get<HighlightAdminYoutubeAppView>(
      HIGHLIGHT_API.ADMIN_YOUTUBE_APP,
    );
    return response.data;
  },

  /** The secret is write-only: an empty one is never sent, so the stored one is kept. */
  async saveYoutubeApp(input: HighlightAdminYoutubeAppUpdateRequest): Promise<void> {
    const { clientSecret, ...rest } = input;
    await apiClient.put<unknown>(HIGHLIGHT_API.ADMIN_YOUTUBE_APP, {
      ...rest,
      ...(clientSecret === undefined || clientSecret === '' ? {} : { clientSecret }),
    });
  },

  async getTiktokApp(): Promise<HighlightAdminTiktokAppView> {
    const response = await apiClient.get<HighlightAdminTiktokAppView>(
      HIGHLIGHT_API.ADMIN_TIKTOK_APP,
    );
    return response.data;
  },

  /** The secret is write-only: an empty one is never sent, so the stored one is kept. */
  async saveTiktokApp(input: HighlightAdminTiktokAppUpdateRequest): Promise<void> {
    const { clientSecret, ...rest } = input;
    await apiClient.put<unknown>(HIGHLIGHT_API.ADMIN_TIKTOK_APP, {
      ...rest,
      ...(clientSecret === undefined || clientSecret === '' ? {} : { clientSecret }),
    });
  },

  async getSourceFetch(): Promise<HighlightAdminSourceFetchView> {
    const response = await apiClient.get<HighlightAdminSourceFetchView>(
      HIGHLIGHT_API.ADMIN_SOURCE_FETCH,
    );
    return response.data;
  },

  /** The token is write-only: an empty one is never sent, and removal is its own flag. */
  async saveSourceFetch(input: HighlightAdminSourceFetchUpdateRequest): Promise<void> {
    const { apiToken, clearToken, ...rest } = input;
    await apiClient.put<unknown>(HIGHLIGHT_API.ADMIN_SOURCE_FETCH, {
      ...rest,
      ...(apiToken === undefined || apiToken === '' ? {} : { apiToken }),
      ...(clearToken === true ? { clearToken } : {}),
    });
  },

  async testSourceFetch(): Promise<HighlightAdminSourceFetchTestResult> {
    const response = await apiClient.post<HighlightAdminSourceFetchTestResult>(
      HIGHLIGHT_API.ADMIN_SOURCE_FETCH_TEST,
      {},
    );
    return response.data;
  },
};
