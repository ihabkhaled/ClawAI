import { apiClient } from '@/services/shared/api-client';
import type {
  ResearchCostQuery,
  ResearchCostReport,
  ResearchGovernanceView,
  ResearchProviderHealthReport,
  SaveResearchPlanLimitRequest,
  UpdateResearchGovernanceRequest,
} from '@/types/research-governance.types';

const BASE = '/research/governance';

/** research-service `/research/governance` (admin, guarded by RESEARCH_PROVIDERS_MANAGE). */
export const researchGovernanceRepository = {
  async get(): Promise<ResearchGovernanceView> {
    const response = await apiClient.get<ResearchGovernanceView>(BASE);
    return response.data;
  },

  async update(body: UpdateResearchGovernanceRequest): Promise<ResearchGovernanceView> {
    const response = await apiClient.patch<ResearchGovernanceView>(BASE, body);
    return response.data;
  },

  async savePlan(
    planSlug: string,
    body: SaveResearchPlanLimitRequest,
  ): Promise<ResearchGovernanceView> {
    const response = await apiClient.put<ResearchGovernanceView>(
      `${BASE}/plans/${encodeURIComponent(planSlug)}`,
      body,
    );
    return response.data;
  },

  async removePlan(planSlug: string): Promise<void> {
    await apiClient.delete(`${BASE}/plans/${encodeURIComponent(planSlug)}`);
  },

  async costs(query: ResearchCostQuery, limit: number): Promise<ResearchCostReport> {
    const params = new URLSearchParams({
      days: String(query.days),
      groupBy: query.groupBy,
      limit: String(limit),
    });
    const response = await apiClient.get<ResearchCostReport>(`${BASE}/costs?${params.toString()}`);
    return response.data;
  },

  async providerHealth(): Promise<ResearchProviderHealthReport> {
    const response = await apiClient.get<ResearchProviderHealthReport>(`${BASE}/provider-health`);
    return response.data;
  },
};
