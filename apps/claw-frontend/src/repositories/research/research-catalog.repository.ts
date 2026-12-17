import { RESEARCH_CATALOG_BASE } from '@/constants/research-catalog.constants';
import { apiClient } from '@/services/shared/api-client';
import type {
  CreateResearchCatalogSourceRequest,
  ResearchCatalogPage,
  ResearchCatalogProbeResult,
  ResearchCatalogQuery,
  ResearchCatalogSource,
  UpdateResearchCatalogSourceRequest,
} from '@/types/research-catalog.types';

/** research-service `/research/catalog/sources` (admin only, RESEARCH_PROVIDERS_MANAGE). */
export const researchCatalogRepository = {
  async list(query: ResearchCatalogQuery): Promise<ResearchCatalogPage> {
    const params: Record<string, string> = {
      page: String(query.page),
      limit: String(query.limit),
    };
    if (query.q !== '') {
      params.q = query.q;
    }
    if (query.country !== '') {
      params.country = query.country;
    }
    if (query.type !== '') {
      params.type = query.type;
    }
    if (query.verdict !== '') {
      params.verdict = query.verdict;
    }
    if (query.enabled !== '') {
      params.enabled = query.enabled;
    }
    const response = await apiClient.get<ResearchCatalogPage>(RESEARCH_CATALOG_BASE, params);
    return response.data;
  },

  async create(body: CreateResearchCatalogSourceRequest): Promise<ResearchCatalogSource> {
    const response = await apiClient.post<ResearchCatalogSource>(RESEARCH_CATALOG_BASE, body);
    return response.data;
  },

  async update(
    id: string,
    body: UpdateResearchCatalogSourceRequest,
  ): Promise<ResearchCatalogSource> {
    const response = await apiClient.patch<ResearchCatalogSource>(
      `${RESEARCH_CATALOG_BASE}/${encodeURIComponent(id)}`,
      body,
    );
    return response.data;
  },

  async probe(id: string): Promise<ResearchCatalogProbeResult> {
    const response = await apiClient.post<ResearchCatalogProbeResult>(
      `${RESEARCH_CATALOG_BASE}/${encodeURIComponent(id)}/probe`,
      {},
    );
    return response.data;
  },
};
