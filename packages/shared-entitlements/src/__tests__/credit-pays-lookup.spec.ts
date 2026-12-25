import { describe, expect, it, vi } from 'vitest';

import { EntitlementsAdapter } from '../entitlements-adapter';

describe('getEntitlements for a call bought credit pays', () => {
  it.each([
    [{ creditPays: true }, '?creditPays=true'],
    [{}, ''],
  ])('asks with %o', async (options, query) => {
    const request = vi.fn().mockResolvedValue({});
    const adapter = Object.create(EntitlementsAdapter.prototype) as EntitlementsAdapter;
    Object.assign(adapter, { requestWithTransportRetry: request });

    await adapter.getEntitlements('u1', options);

    expect(request).toHaveBeenCalledWith('GET', `/api/v1/internal/users/u1/entitlements${query}`);
  });
});
