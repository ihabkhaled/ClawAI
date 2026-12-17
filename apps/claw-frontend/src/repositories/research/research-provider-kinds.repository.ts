import { apiClient } from '@/services/shared/api-client';
import type {
  ResearchProviderKindDetail,
  ResearchProviderKindSummary,
} from '@/types/research-provider-kind.types';

const BASE = '/research/search-providers/kinds';

export const researchProviderKindsRepository = {
  async list(): Promise<ResearchProviderKindSummary[]> {
    const response = await apiClient.get<ResearchProviderKindSummary[]>(BASE);
    return response.data;
  },

  /** Admin only: default addresses, key rules, accepted config and engines. */
  async details(): Promise<ResearchProviderKindDetail[]> {
    const response = await apiClient.get<ResearchProviderKindDetail[]>(`${BASE}/details`);
    return response.data;
  },
};
