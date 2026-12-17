import { apiClient } from '@/services/shared/api-client';
import type {
  CreateFromTemplateRequest,
  ResearchProviderTemplate,
  ResearchProviderTemplateDetail,
  ResearchProviderTryResult,
  ResearchProviderUsage,
  ResearchProviderVendorKeyResult,
  UpdateResearchTemplateRequest,
} from '@/types/research-provider-template.types';
import type { SanitizedResearchProvider } from '@/types/research.types';

const BASE = '/research';

/** The admin routes that add, copy, key and try search providers from templates. */
export const researchTemplateRepository = {
  async listTemplates(): Promise<ResearchProviderTemplate[]> {
    const response = await apiClient.get<ResearchProviderTemplate[]>(
      `${BASE}/search-provider-templates`,
    );
    return response.data;
  },

  async getTemplate(id: string): Promise<ResearchProviderTemplateDetail> {
    const response = await apiClient.get<ResearchProviderTemplateDetail>(
      `${BASE}/search-provider-templates/${id}`,
    );
    return response.data;
  },

  async updateTemplate(
    id: string,
    body: UpdateResearchTemplateRequest,
  ): Promise<ResearchProviderTemplate> {
    const response = await apiClient.patch<ResearchProviderTemplate>(
      `${BASE}/search-provider-templates/${id}`,
      body,
    );
    return response.data;
  },

  async createFromTemplate(body: CreateFromTemplateRequest): Promise<SanitizedResearchProvider> {
    const response = await apiClient.post<SanitizedResearchProvider>(
      `${BASE}/search-providers/from-template`,
      body,
    );
    return response.data;
  },

  async setVendorKey(body: {
    vendor: string;
    apiKey: string;
    enableDefaults: boolean;
  }): Promise<ResearchProviderVendorKeyResult> {
    const response = await apiClient.post<ResearchProviderVendorKeyResult>(
      `${BASE}/search-providers/vendor-key`,
      body,
    );
    return response.data;
  },

  async duplicate(
    id: string,
    body: { name: string; engineId?: string },
  ): Promise<SanitizedResearchProvider> {
    const response = await apiClient.post<SanitizedResearchProvider>(
      `${BASE}/search-providers/${id}/duplicate`,
      body,
    );
    return response.data;
  },

  async usage(id: string): Promise<ResearchProviderUsage> {
    const response = await apiClient.get<ResearchProviderUsage>(
      `${BASE}/search-providers/${id}/usage`,
    );
    return response.data;
  },

  async clearCredit(id: string): Promise<void> {
    await apiClient.post(`${BASE}/search-providers/${id}/clear-credit`, {});
  },

  /** `sample` is the admin's own text (a link, a handle or search words); none means the safe default for the row. */
  async tryProvider(id: string, sample?: string): Promise<ResearchProviderTryResult> {
    const response = await apiClient.post<ResearchProviderTryResult>(
      `${BASE}/search-providers/${id}/try`,
      sample === undefined ? {} : { sample },
    );
    return response.data;
  },
};
