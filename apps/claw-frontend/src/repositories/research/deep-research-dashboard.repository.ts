import { apiClient } from '@/services/shared/api-client';
import type {
  DeepDashboardJobFilters,
  DeepDashboardJobsPage,
  DeepDashboardOverview,
} from '@/types/deep-research-dashboard.types';

const BASE = '/research/deep/admin';

/** research-service `/research/deep/admin/dashboard` and `/jobs`: admin only, read only. */
export const deepResearchDashboardRepository = {
  async overview(days: number): Promise<DeepDashboardOverview> {
    const response = await apiClient.get<DeepDashboardOverview>(`${BASE}/dashboard`, {
      days: String(days),
    });
    return response.data;
  },

  async jobs(
    filters: DeepDashboardJobFilters,
    page: number,
    limit: number,
  ): Promise<DeepDashboardJobsPage> {
    const params: Record<string, string> = { page: String(page), limit: String(limit) };
    const optional: [string, string][] = [
      ['q', filters.q.trim()],
      ['status', filters.status ?? ''],
      ['plan', filters.plan.trim()],
      ['from', filters.from === '' ? '' : `${filters.from}T00:00:00.000Z`],
      ['to', filters.to === '' ? '' : `${filters.to}T23:59:59.999Z`],
    ];
    for (const [key, value] of optional) {
      if (value !== '') {
        Object.assign(params, { [key]: value });
      }
    }
    const response = await apiClient.get<DeepDashboardJobsPage>(`${BASE}/jobs`, params);
    return response.data;
  },
};
