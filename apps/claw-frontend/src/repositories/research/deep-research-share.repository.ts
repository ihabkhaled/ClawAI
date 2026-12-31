import { API_BASE_URL } from '@/constants';
import { DEEP_SHARE_PUBLIC_API_PATH } from '@/constants/deep-research-share.constants';
import { ApiClientError, apiClient } from '@/services/shared/api-client';
import type {
  DeepShareCreated,
  DeepSharePublicView,
  DeepShareStatus,
} from '@/types/deep-research-share.types';

const sharePath = (jobId: string): string =>
  `/research/deep/jobs/${encodeURIComponent(jobId)}/share`;

export const deepResearchShareRepository = {
  async status(jobId: string): Promise<DeepShareStatus> {
    const response = await apiClient.get<DeepShareStatus>(sharePath(jobId));
    return response.data;
  },

  async create(jobId: string, expiresInHours: number | null): Promise<DeepShareCreated> {
    const response = await apiClient.post<DeepShareCreated>(sharePath(jobId), { expiresInHours });
    return response.data;
  },

  async stop(jobId: string): Promise<void> {
    await apiClient.delete(sharePath(jobId));
  },

  // The anonymous read. Not through the axios client: that one sends the stored bearer token and, on a 401,
  // redirects to /login. The token goes in the body so no URL, and so no log, holds it.
  async read(token: string): Promise<DeepSharePublicView> {
    const response = await fetch(`${API_BASE_URL}${DEEP_SHARE_PUBLIC_API_PATH}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'omit',
      cache: 'no-store',
      referrerPolicy: 'no-referrer',
      body: JSON.stringify({ token }),
    });
    if (!response.ok) {
      throw new ApiClientError({ message: 'Shared report failed', status: response.status });
    }
    return (await response.json()) as DeepSharePublicView;
  },
};
