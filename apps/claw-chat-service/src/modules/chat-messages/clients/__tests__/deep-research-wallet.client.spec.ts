import { vi } from 'vitest';

import { DeepResearchWalletClient } from '../deep-research-wallet.client';

const http = vi.hoisted(() => vi.fn());

vi.mock('../../../../common/utilities', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  httpRequest: http,
  buildInterServiceAuthHeader: () => 'Service t',
}));
vi.mock('../../../../app/config/app.config', () => ({
  AppConfig: { get: () => ({ AUTH_SERVICE_URL: 'http://auth.test' }) },
}));

const wallet = {
  availableMicroUsd: 0,
  purchasedMicroUsd: 0,
  adminBypass: false,
  meteringEnabled: true,
  freeAllowance: { limit: 10, used: 10, remaining: 0, meterUsedPercent: 100 },
  grantMicroUsd: 1,
};

describe('DeepResearchWalletClient', () => {
  beforeEach(() => {
    http.mockReset();
  });

  it('reads the wallet with the service token and keeps only the figures the check uses', async () => {
    http.mockResolvedValue({ ok: true, status: 200, data: wallet });

    const read = await new DeepResearchWalletClient().read('user 1');

    expect(http.mock.calls[0]?.[0]).toMatchObject({
      url: 'http://auth.test/api/v1/internal/credit/wallet/user%201',
      method: 'GET',
      headers: { Authorization: 'Service t' },
    });
    expect(read).toMatchObject({ availableMicroUsd: 0, adminBypass: false });
    expect(read).not.toHaveProperty('grantMicroUsd');
  });

  it('answers null, never an error, when auth-service does not answer or answers oddly', async () => {
    http.mockRejectedValueOnce(new Error('ECONNREFUSED'));
    await expect(new DeepResearchWalletClient().read('u')).resolves.toBeNull();

    http.mockResolvedValueOnce({ ok: false, status: 500, data: {} });
    await expect(new DeepResearchWalletClient().read('u')).resolves.toBeNull();

    http.mockResolvedValueOnce({ ok: true, status: 200, data: { nonsense: true } });
    await expect(new DeepResearchWalletClient().read('u')).resolves.toBeNull();
  });
});
