import { beforeEach, describe, expect, it, vi } from 'vitest';

import { SearchProviderKind } from '../../../../common/enums/search-provider-kind.enum';
import { PROVIDER_TRY_QUERY } from '../../constants/search-provider-audit.constants';
import { SearchProviderService } from '../search-provider.service';
import type { SearchProvider } from '../../../../generated/prisma';

vi.mock('../../../../common/utilities/crypto.utility', () => ({
  encryptString: (value: string) => value,
  decryptString: (value: string) => value,
}));

const row = {
  id: 'p1',
  kind: SearchProviderKind.GENERIC_HTTP,
  baseUrl: 'https://vendor.example',
  encryptedSecret: null,
  publicConfig: {},
  timeoutMs: 5_000,
  archivedAt: null,
} as unknown as SearchProvider;

const item = (n: number) => ({
  id: `r${n}`,
  title: `Title ${n}`,
  url: `https://site${n}.example/`,
  snippet: `Snippet ${n}`,
  publishedAt: null,
  freshness: null,
  score: 0.5,
});

describe('SearchProviderService.tryOut: the admin Try button', () => {
  const repository = { findById: vi.fn(), update: vi.fn() };
  const search = vi.fn();
  const service = new SearchProviderService(
    repository as never,
    { getAdapter: () => ({ search }) } as never,
    {} as never,
    { reset: vi.fn() } as never,
  );

  const onSearchFailure = vi.fn(async (..._args: unknown[]) => {});
  const withCredit = new SearchProviderService(
    repository as never,
    { getAdapter: () => ({ search }) } as never,
    {} as never,
    { reset: vi.fn() } as never,
    undefined,
    { onSearchFailure } as never,
  );

  beforeEach(() => {
    vi.clearAllMocks();
    repository.findById.mockResolvedValue(row);
  });

  it('sends the fixed sentence and shows only the first three results, as title, address and snippet', async () => {
    search.mockResolvedValue({ results: [1, 2, 3, 4, 5].map(item), latencyMs: 12 });

    const result = await service.tryOut('p1');

    expect(search.mock.calls[0]?.[0]).toMatchObject({ query: PROVIDER_TRY_QUERY, maxResults: 3 });
    expect(result.ok).toBe(true);
    expect(result.query).toBe(PROVIDER_TRY_QUERY);
    expect(result.results).toHaveLength(3);
    expect(Object.keys(result.results[0] ?? {}).sort()).toEqual(['snippet', 'title', 'url']);
    expect(repository.update).not.toHaveBeenCalled();
  });

  it('treats an out-of-credit answer like a search does: marks the row and says so in plain words', async () => {
    const { GenericHttpFailure, GenericHttpSearchError } =
      await import('../../errors/generic-http-search.error');
    search.mockRejectedValue(
      new GenericHttpSearchError(
        GenericHttpFailure.OUT_OF_CREDIT,
        'SerpApi search failed: HTTP 402',
        429,
      ),
    );
    const result = await withCredit.tryOut('p1');
    expect(result.ok).toBe(false);
    expect(result.errorMessage).toContain('out of credit');
    expect(result.errorMessage).not.toContain('402');
    expect(onSearchFailure).toHaveBeenCalledTimes(1);
    expect(onSearchFailure.mock.calls[0]?.[0]).toBe(row);
  });

  it('turns an adapter failure into a fixed sentence, never the raw error', async () => {
    search.mockRejectedValue(new Error('getaddrinfo ENOTFOUND internal.corp'));

    const result = await service.tryOut('p1');

    expect(result.ok).toBe(false);
    expect(result.results).toEqual([]);
    expect(JSON.stringify(result)).not.toContain('internal.corp');
  });
});
