import { apiClient } from '@/services/shared/api-client';
import type {
  AffordabilityOverrides,
  AffordabilityPreview,
  AffordabilityRule,
} from '@/types/plan-affordability.types';

const BASE = '/admin/plan-model-affordability';

export const planAffordabilityRepository = {
  async preview(draft: Partial<AffordabilityRule>): Promise<AffordabilityPreview> {
    const query = new URLSearchParams(
      Object.entries(draft).map(([key, value]) => [key, String(value)]),
    ).toString();
    const response = await apiClient.get<AffordabilityPreview>(
      query === '' ? BASE : `${BASE}?${query}`,
    );
    return response.data;
  },

  async saveOverrides(planId: string, overrides: AffordabilityOverrides): Promise<void> {
    await apiClient.put(`${BASE}/${encodeURIComponent(planId)}/overrides`, overrides);
  },
};
