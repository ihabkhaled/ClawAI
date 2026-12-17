import { beforeEach, describe, expect, it, vi } from 'vitest';

import { researchRepository } from '@/repositories/research/research.repository';
import { apiClient } from '@/services/shared/api-client';

vi.mock('@/services/shared/api-client', () => ({ apiClient: { get: vi.fn() } }));

const get = vi.mocked(apiClient.get);

describe('the research picker reads the choices route, not the admin list', () => {
  beforeEach(() => {
    get.mockReset();
  });

  it('asks /research/search-providers/choices', async () => {
    get.mockResolvedValue({
      data: [{ id: 'p1', kind: 'GENERIC_HTTP', name: 'Mojeek', enabled: true }],
      status: 200,
    });

    const choices = await researchRepository.listProviderChoices();

    expect(get).toHaveBeenCalledWith('/research/search-providers/choices');
    expect(choices).toEqual([{ id: 'p1', kind: 'GENERIC_HTTP', name: 'Mojeek', enabled: true }]);
  });

  it('keeps the full list on its own admin route', async () => {
    get.mockResolvedValue({ data: [], status: 200 });

    await researchRepository.listProviders();

    expect(get).toHaveBeenCalledWith('/research/search-providers');
  });
});
