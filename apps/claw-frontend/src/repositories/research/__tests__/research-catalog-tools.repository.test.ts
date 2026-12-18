import { beforeEach, describe, expect, it, vi } from 'vitest';

import { researchCatalogToolsRepository } from '@/repositories/research/research-catalog-tools.repository';
import { apiClient } from '@/services/shared/api-client';

vi.mock('@/services/shared/api-client', () => ({
  apiClient: { get: vi.fn(), post: vi.fn(), delete: vi.fn() },
}));

const get = vi.mocked(apiClient.get);
const post = vi.mocked(apiClient.post);
const del = vi.mocked(apiClient.delete);

describe('researchCatalogToolsRepository', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    get.mockResolvedValue({ data: [], status: 200 });
    post.mockResolvedValue({ data: { id: 'x' }, status: 200 });
    del.mockResolvedValue({ data: undefined, status: 200 });
  });

  it('sends dryRun only for a preview', async () => {
    const payload = { runId: 'r', vantage: 'v', sites: [] };
    await researchCatalogToolsRepository.importProbes(payload, true);
    await researchCatalogToolsRepository.importProbes(payload, false);

    expect(post).toHaveBeenNthCalledWith(1, '/research/catalog/sources/import', {
      ...payload,
      dryRun: true,
    });
    expect(post).toHaveBeenNthCalledWith(2, '/research/catalog/sources/import', payload);
  });

  it('lists, starts and cancels probe runs', async () => {
    expect(await researchCatalogToolsRepository.listRuns()).toEqual([]);
    await researchCatalogToolsRepository.startRun({ country: 'EG' });
    await researchCatalogToolsRepository.cancelRun('a/b');

    expect(post).toHaveBeenCalledWith('/research/catalog/probe-runs', { country: 'EG' });
    expect(post).toHaveBeenCalledWith('/research/catalog/probe-runs/a%2Fb/cancel', {});
  });

  it('lists, adds and removes blocks', async () => {
    await researchCatalogToolsRepository.listBlocks();
    await researchCatalogToolsRepository.addBlock({ domain: 'a.example', reason: 'asked' });
    await researchCatalogToolsRepository.removeBlock('b 1');

    expect(get).toHaveBeenCalledWith('/research/reading-blocks');
    expect(post).toHaveBeenCalledWith('/research/reading-blocks', {
      domain: 'a.example',
      reason: 'asked',
    });
    expect(del).toHaveBeenCalledWith('/research/reading-blocks/b%201');
  });
});
