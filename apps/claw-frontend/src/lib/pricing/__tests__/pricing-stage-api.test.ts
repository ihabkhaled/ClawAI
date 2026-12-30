import { afterEach, describe, expect, it, vi } from 'vitest';

import { fetchPricingStage } from '@/lib/pricing/pricing-stage-api';

const answer = (body: unknown, ok = true): void => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok, json: () => Promise.resolve(body) }));
};

describe('fetchPricingStage', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('asks the public auth route without a token', async () => {
    vi.stubEnv('AUTH_SERVICE_URL', 'https://auth.test/');
    answer({ notice: false });

    await expect(fetchPricingStage()).resolves.toEqual({ notice: false, deepResearchRule: null });
    expect(fetch).toHaveBeenCalledWith(
      'https://auth.test/api/v1/credit/pricing-stage',
      expect.objectContaining({ cache: 'no-store', headers: { Accept: 'application/json' } }),
    );
  });

  it('keeps the notice when auth-service refuses', async () => {
    vi.stubEnv('AUTH_SERVICE_URL', 'https://auth.test');
    answer({ notice: false }, false);

    await expect(fetchPricingStage()).resolves.toEqual({ notice: true, deepResearchRule: null });
  });

  it('keeps the notice when auth-service cannot be reached', async () => {
    vi.stubEnv('AUTH_SERVICE_URL', 'https://auth.test');
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('down')));

    await expect(fetchPricingStage()).resolves.toEqual({ notice: true, deepResearchRule: null });
  });

  it('keeps the notice without asking when no auth address is configured', async () => {
    vi.stubEnv('AUTH_SERVICE_URL', '');
    vi.stubGlobal('fetch', vi.fn());

    await expect(fetchPricingStage()).resolves.toEqual({ notice: true, deepResearchRule: null });
    expect(fetch).not.toHaveBeenCalled();
  });
});
