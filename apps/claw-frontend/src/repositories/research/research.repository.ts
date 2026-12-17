import { apiClient } from '@/services/shared/api-client';
import type {
  CreateResearchProviderRequest,
  FetchStrategyStatus,
  ProviderHealthResult,
  ResearchRun,
  ResearchProviderChoice,
  SanitizedResearchProvider,
} from '@/types';
import type { UpdateResearchProviderRequest } from '@/types/research-provider-edit.types';

const BASE = '/research';

export const researchRepository = {
  /** The picker's choices: any research user may read them (id, name, kind only). */
  async listProviderChoices(): Promise<ResearchProviderChoice[]> {
    const response = await apiClient.get<ResearchProviderChoice[]>(
      `${BASE}/search-providers/choices`,
    );
    return response.data;
  },

  /** The full list: administrators only. */
  async listProviders(): Promise<SanitizedResearchProvider[]> {
    const response = await apiClient.get<SanitizedResearchProvider[]>(`${BASE}/search-providers`);
    return response.data;
  },

  async getProvider(id: string): Promise<SanitizedResearchProvider> {
    const response = await apiClient.get<SanitizedResearchProvider>(
      `${BASE}/search-providers/${id}`,
    );
    return response.data;
  },

  async createProvider(body: CreateResearchProviderRequest): Promise<SanitizedResearchProvider> {
    const response = await apiClient.post<SanitizedResearchProvider>(
      `${BASE}/search-providers`,
      body,
    );
    return response.data;
  },

  async updateProvider(
    id: string,
    body: UpdateResearchProviderRequest,
  ): Promise<SanitizedResearchProvider> {
    const response = await apiClient.patch<SanitizedResearchProvider>(
      `${BASE}/search-providers/${id}`,
      body,
    );
    return response.data;
  },

  async deleteProvider(id: string): Promise<void> {
    await apiClient.delete(`${BASE}/search-providers/${id}`);
  },

  async testProvider(id: string): Promise<ProviderHealthResult> {
    const response = await apiClient.post<ProviderHealthResult>(
      `${BASE}/search-providers/${id}/test`,
      {},
    );
    return response.data;
  },

  async listFetchStrategies(): Promise<FetchStrategyStatus[]> {
    const response = await apiClient.get<FetchStrategyStatus[]>(`${BASE}/fetch-strategies`);
    return response.data;
  },

  async listRuns(limit = 20): Promise<ResearchRun[]> {
    const response = await apiClient.get<ResearchRun[]>(`${BASE}/runs?limit=${String(limit)}`);
    return response.data;
  },

  async getRun(id: string): Promise<ResearchRun> {
    const response = await apiClient.get<ResearchRun>(`${BASE}/runs/${id}`);
    return response.data;
  },
};
