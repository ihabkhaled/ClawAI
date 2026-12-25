import { httpRequest } from '@claw/shared-utilities';

import { createLoadedSettingsReader } from '../../../tunable-settings/__tests__/support/settings-reader.helper';
import { CreditWalletClient } from '../credit-wallet.client';

vi.mock('@claw/shared-utilities', () => ({ httpRequest: vi.fn() }));
vi.mock('../../../../app/config/app.config', () => ({
  AppConfig: {
    get: () => ({ AUTH_SERVICE_URL: 'http://auth', INTER_SERVICE_AUTH_TOKEN: 'token' }),
  },
}));

describe('CreditWalletClient', () => {
  const request = vi.mocked(httpRequest);
  let client: CreditWalletClient;

  beforeAll(async () => {
    client = new CreditWalletClient(await createLoadedSettingsReader());
  });

  const answer = (data: unknown, ok = true): void => {
    request.mockResolvedValueOnce({ ok, status: ok ? 200 : 503, data } as never);
  };

  it('reads the two figures with the service token and a timeout', async () => {
    answer({ purchasedMicroUsd: 3, availableMicroUsd: 2, grantMicroUsd: 1 });

    await expect(client.read('u/1')).resolves.toEqual({
      purchasedMicroUsd: 3,
      availableMicroUsd: 2,
    });
    expect(request).toHaveBeenCalledWith(
      expect.objectContaining({
        url: 'http://auth/api/v1/internal/credit/wallet/u%2F1',
        headers: { Authorization: 'Service token' },
        timeoutMs: 5_000,
      }),
    );
  });

  it.each([
    ['an error status', {}, false],
    ['a missing figure', { purchasedMicroUsd: 3 }, true],
    ['a negative figure', { purchasedMicroUsd: -1, availableMicroUsd: 0 }, true],
    ['text instead of a number', { purchasedMicroUsd: '3', availableMicroUsd: 0 }, true],
  ])('throws on %s', async (_name, data, ok) => {
    answer(data, ok);

    await expect(client.read('u1')).rejects.toThrow();
  });
});
