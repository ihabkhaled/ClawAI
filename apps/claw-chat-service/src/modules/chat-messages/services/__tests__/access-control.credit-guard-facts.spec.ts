import { vi } from 'vitest';
import { AccessControlService } from '../access-control.service';
import { wouldSpendPurchasedCredit } from '../../utilities/credit-guard.utility';
import type { PaygMeter } from '@claw/shared-entitlements';

/**
 * Wire contract for `paygWallet.turnCeilingMicroUsd` (ADR-296): the REAL entitlements adapter reads
 * auth's JSON, and the guard facts keep the field when it is there and still parse without it
 * (an older auth-service). Only `fetch` is faked.
 */
vi.mock('../../clients/model-exposure.client', () => ({
  ModelExposureClient: vi.fn(function () {
    return {};
  }),
}));
vi.mock('../../../../app/config/app.config', () => ({
  AppConfig: {
    get: vi.fn().mockReturnValue({
      AUTH_SERVICE_URL: 'http://auth:4001',
      INTER_SERVICE_AUTH_TOKEN: 'tok',
    }),
  },
}));

const entitlementsBody = (wallet: unknown) => ({
  userId: 'u1',
  role: 'USER',
  isAdmin: false,
  permissions: ['CHAT_USE'],
  creditFallbackMode: 'ASK',
  ...(wallet === undefined ? {} : { paygWallet: wallet }),
});

describe('creditGuardFactsFor: the wallet wire', () => {
  const realFetch = globalThis.fetch;
  const service = () => new AccessControlService({} as unknown as PaygMeter);
  const answerWith = (body: unknown) => {
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => body,
    }) as unknown as typeof fetch;
  };

  afterEach(() => {
    globalThis.fetch = realFetch;
  });

  it('keeps turnCeilingMicroUsd as auth sent it', async () => {
    const wallet = {
      grantAvailableMicroUsd: 10,
      purchasedMicroUsd: 500_000,
      turnCeilingMicroUsd: 250_000,
    };
    answerWith(entitlementsBody(wallet));
    const facts = await service().creditGuardFactsFor('u1');
    expect(facts).toEqual({ mode: 'ASK', wallet });
    expect(wouldSpendPurchasedCredit(facts.wallet)).toBe(true);
  });

  it('still parses a payload without the field, and then does not guard', async () => {
    const wallet = { grantAvailableMicroUsd: 0, purchasedMicroUsd: 500_000 };
    answerWith(entitlementsBody(wallet));
    const facts = await service().creditGuardFactsFor('u1');
    expect(facts.wallet).toEqual(wallet);
    expect(wouldSpendPurchasedCredit(facts.wallet)).toBe(false);
  });

  it('reads a payload with no wallet at all as no figures', async () => {
    answerWith(entitlementsBody(undefined));
    const facts = await service().creditGuardFactsFor('u1');
    expect(facts.wallet).toBeNull();
  });
});
