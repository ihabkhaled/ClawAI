import { beforeEach, describe, expect, it, vi } from 'vitest';

import { SearchProviderKind } from '../../../../common/enums/search-provider-kind.enum';
import { sanitizeProvider } from '../../utilities/provider-sanitizer.utility';
import { SearchProviderService } from '../search-provider.service';
import type { SearchProvider } from '../../../../generated/prisma';

vi.mock('../../../../common/utilities/crypto.utility', () => ({
  encryptString: (value: string) => value,
  decryptString: (value: string) => value,
}));

const RAW = 'getaddrinfo ENOTFOUND searxng-internal.corp';
const row = {
  id: 'p1',
  kind: SearchProviderKind.SEARXNG,
  baseUrl: 'http://searxng:8080',
  encryptedSecret: null,
  publicConfig: {},
  timeoutMs: 10_000,
  validationError: null,
} as unknown as SearchProvider;

describe('SearchProviderService.testConnection: what is stored and returned', () => {
  const repository = { findById: vi.fn(), update: vi.fn() };
  const healthCheck = vi.fn();
  const breaker = { reset: vi.fn() };
  const service = new SearchProviderService(
    repository as never,
    { getAdapter: () => ({ healthCheck }) } as never,
    {} as never,
    breaker as never,
  );

  beforeEach(() => {
    vi.clearAllMocks();
    repository.findById.mockResolvedValue(row);
  });

  it('stores and returns a fixed sentence, never the raw error text', async () => {
    healthCheck.mockResolvedValue({ healthy: false, latencyMs: 3, errorMessage: RAW });

    const result = await service.testConnection('p1');

    expect(result).toEqual({
      healthy: false,
      latencyMs: 3,
      errorMessage: 'It could not be reached.',
    });
    expect(repository.update).toHaveBeenCalledWith(
      'p1',
      expect.objectContaining({ validationError: 'It could not be reached.', status: 'INVALID' }),
    );
    expect(breaker.reset).not.toHaveBeenCalled();
  });

  it('a passing test clears the error and forgets an open breaker', async () => {
    healthCheck.mockResolvedValue({ healthy: true, latencyMs: 3 });

    await expect(service.testConnection('p1')).resolves.toEqual({ healthy: true, latencyMs: 3 });

    expect(repository.update).toHaveBeenCalledWith(
      'p1',
      expect.objectContaining({ validationError: null, status: 'ACTIVE' }),
    );
    expect(breaker.reset).toHaveBeenCalledWith('p1');
  });

  it('an old stored raw error is mapped when the provider is read', () => {
    expect(sanitizeProvider({ ...row, validationError: RAW }).validationError).toBe(
      'It could not be reached.',
    );
    expect(sanitizeProvider({ ...row, validationError: 'HTTP 401' }).validationError).toBe(
      'HTTP 401',
    );
  });
});
