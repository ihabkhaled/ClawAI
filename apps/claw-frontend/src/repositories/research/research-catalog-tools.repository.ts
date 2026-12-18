import {
  RESEARCH_CATALOG_IMPORT_PATH,
  RESEARCH_CATALOG_PROBE_RUN_BASE,
  RESEARCH_READING_BLOCK_BASE,
} from '@/constants/research-catalog-tools.constants';
import { apiClient } from '@/services/shared/api-client';
import type {
  CreateResearchReadingBlockRequest,
  ResearchCatalogImportPayload,
  ResearchCatalogImportSummary,
  ResearchCatalogProbeRun,
  ResearchReadingBlock,
} from '@/types/research-catalog-tools.types';

/** Catalogue import, catalogue-wide probe runs and the reading block list (admin only, RESEARCH_PROVIDERS_MANAGE). */
export const researchCatalogToolsRepository = {
  async importProbes(
    payload: ResearchCatalogImportPayload,
    dryRun: boolean,
  ): Promise<ResearchCatalogImportSummary> {
    const response = await apiClient.post<ResearchCatalogImportSummary>(
      RESEARCH_CATALOG_IMPORT_PATH,
      { ...payload, ...(dryRun ? { dryRun: true } : {}) },
    );
    return response.data;
  },

  async listRuns(): Promise<ResearchCatalogProbeRun[]> {
    const response = await apiClient.get<ResearchCatalogProbeRun[]>(
      RESEARCH_CATALOG_PROBE_RUN_BASE,
    );
    return response.data;
  },

  async startRun(body: { country?: string }): Promise<ResearchCatalogProbeRun> {
    const response = await apiClient.post<ResearchCatalogProbeRun>(
      RESEARCH_CATALOG_PROBE_RUN_BASE,
      body,
    );
    return response.data;
  },

  async cancelRun(id: string): Promise<ResearchCatalogProbeRun> {
    const response = await apiClient.post<ResearchCatalogProbeRun>(
      `${RESEARCH_CATALOG_PROBE_RUN_BASE}/${encodeURIComponent(id)}/cancel`,
      {},
    );
    return response.data;
  },

  async listBlocks(): Promise<ResearchReadingBlock[]> {
    const response = await apiClient.get<ResearchReadingBlock[]>(RESEARCH_READING_BLOCK_BASE);
    return response.data;
  },

  async addBlock(body: CreateResearchReadingBlockRequest): Promise<ResearchReadingBlock> {
    const response = await apiClient.post<ResearchReadingBlock>(RESEARCH_READING_BLOCK_BASE, body);
    return response.data;
  },

  async removeBlock(id: string): Promise<void> {
    await apiClient.delete<void>(`${RESEARCH_READING_BLOCK_BASE}/${encodeURIComponent(id)}`);
  },
};
