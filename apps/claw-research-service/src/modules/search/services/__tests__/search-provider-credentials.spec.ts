import { beforeEach, describe, expect, it, vi } from 'vitest';

import { SearchProviderKind } from '../../../../common/enums/search-provider-kind.enum';
import { SearchProviderService } from '../search-provider.service';
import type { SearchProvider } from '../../../../generated/prisma';

vi.mock('../../../../common/utilities/crypto.utility', () => ({
  encryptString: (value: string) => value,
  decryptString: (value: string) => value,
}));

const provider = (overrides: Partial<SearchProvider>): SearchProvider =>
  ({
    id: 'p1',
    kind: SearchProviderKind.OLLAMA_WEB,
    baseUrl: 'https://ollama.com',
    encryptedSecret: null,
    publicConfig: {},
    timeoutMs: 10_000,
    ...overrides,
  }) as SearchProvider;

// Production had an Ollama key on the connector and none on the search provider, so every
// Ollama web search went out unsigned and fell back to scraping (2026-11-29).
describe('SearchProviderService.buildContext credentials', () => {
  const getCloudApiKey = vi.fn();
  const service = new SearchProviderService(
    {} as never,
    {} as never,
    {
      getCloudApiKey,
    } as never,
    {} as never,
  );

  beforeEach(() => {
    getCloudApiKey.mockReset();
    getCloudApiKey.mockResolvedValue('borrowed-key');
  });

  it.each(['https://ollama.com', '', 'https://ollama.com/'])(
    'borrows the connector key for a keyless Ollama web provider at "%s"',
    async (baseUrl) => {
      const context = await service.buildContext(provider({ baseUrl }));

      expect(context.credentials.apiKey).toBe('borrowed-key');
    },
  );

  it('keeps its own key and does not ask the connector', async () => {
    const context = await service.buildContext(
      provider({ encryptedSecret: JSON.stringify({ apiKey: 'own-key' }) }),
    );

    expect(context.credentials.apiKey).toBe('own-key');
    expect(getCloudApiKey).not.toHaveBeenCalled();
  });

  it.each([
    'https://search.example.test',
    'http://ollama.com',
    'https://ollama.com.example.test',
    'https://evil-ollama.com',
  ])('never sends the connector key to %s', async (baseUrl) => {
    const context = await service.buildContext(provider({ baseUrl }));

    expect(context.credentials.apiKey).toBeUndefined();
    expect(getCloudApiKey).not.toHaveBeenCalled();
  });

  it('borrows nothing for another provider kind', async () => {
    const context = await service.buildContext(provider({ kind: SearchProviderKind.EXA }));

    expect(context.credentials.apiKey).toBeUndefined();
    expect(getCloudApiKey).not.toHaveBeenCalled();
  });

  it('stays keyless when the connector has no cloud key', async () => {
    getCloudApiKey.mockResolvedValue(undefined);

    const context = await service.buildContext(provider({}));

    expect(context.credentials).toEqual({});
  });
});
