import { type Mock, vi } from 'vitest';
import { PaygBillingMode, PaygSurface, UserRole } from '@claw/shared-types';
import { httpRequest } from '@claw/shared-utilities';

import { type RedisService } from '../../../../infrastructure/redis/redis.service';
import { createDefaultSettingsReader } from '../../../tunable-settings/__tests__/support/settings-reader.helper';
import { ModelRateClient } from '../../clients/model-rate.client';
import { CreditReservationManager } from '../credit-reservation.manager';
import { gatedWalletMock } from './support/wallet-gate.helper';

vi.mock('@claw/shared-utilities', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  httpRequest: vi.fn(),
}));

vi.mock('../../../../app/config/app.config', () => ({
  AppConfig: { get: () => ({ ROUTING_SERVICE_URL: 'https://routing.test' }) },
}));

vi.mock('../../../../common/utilities', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  buildInterServiceAuthHeader: () => 'Service tok',
}));

/**
 * A long prompt steps a Gemini Pro model up to a dearer price (Google: over 200,000 input tokens).
 * Routing sends the tier, the rate client must keep it, and the hold must cover the charge:
 * settlement takes `min(actual, held)`, so a hold sized at the short-prompt price would be the
 * platform paying the difference. The real rate client and the real manager, reserve then finalize.
 */

const ROUTING_ANSWER = {
  provider: 'GEMINI',
  model: 'gemini-3.1-pro-preview',
  version: 2,
  currency: 'USD',
  inputPerMillionMicroUsd: 2_000_000,
  outputPerMillionMicroUsd: 12_000_000,
  cachedInputPerMillionMicroUsd: 200_000,
  cacheWritePerMillionMicroUsd: null,
  reasoningPerMillionMicroUsd: 12_000_000,
  imagePerUnitMicroUsd: null,
  audioPerUnitMicroUsd: null,
  videoPerUnitMicroUsd: null,
  toolCallPerUnitMicroUsd: null,
  searchCallPerUnitMicroUsd: null,
  ttsPerCharacterMicroUsd: null,
  longContextThresholdTokens: 200_000,
  longContextInputPerMillionMicroUsd: 4_000_000,
  longContextCachedInputPerMillionMicroUsd: 400_000,
  longContextOutputPerMillionMicroUsd: 18_000_000,
  costClass: 'PREMIUM',
  isAdminOverride: false,
  effectiveFrom: '2026-11-30T00:00:00.000Z',
  lastVerifiedAt: null,
  source: 'SEED',
  isPriced: true,
  localComputeOwnership: null,
};

const RICH = 1_000_000_000_000n;

const wallet = {
  id: 'wallet-1',
  userId: 'user-1',
  grantMicroUsd: RICH,
  purchasedMicroUsd: 0n,
  reservedMicroUsd: 0n,
};

const record = (held: bigint) => ({
  userId: 'user-1',
  reservationId: 'res-1',
  requestId: 'req-1',
  provider: 'GEMINI',
  model: 'gemini-3.1-pro-preview',
  workflow: null,
  isPayg: true,
  isFreeAllowance: false,
  creditGrantMicroUsd: held,
  creditPurchasedMicroUsd: 0n,
  estimatedCostMicroUsd: 0n,
  dayKey: '2026-11-30',
  weekKey: '2026-W49',
  monthKey: '2026-11',
});

const build = (): {
  manager: CreditReservationManager;
  wallets: { applyHold: Mock; applySettlement: Mock; ensure: Mock };
  usage: { findByReservationId: Mock };
} => {
  const rates = new ModelRateClient({
    get: vi.fn().mockResolvedValue(null),
    set: vi.fn().mockResolvedValue(undefined),
    del: vi.fn().mockResolvedValue(undefined),
  } as unknown as RedisService);
  const wallets = {
    ensure: vi.fn().mockResolvedValue(wallet),
    getBalances: vi.fn().mockResolvedValue({ wallet, availableMicroUsd: RICH }),
    applyHold: vi.fn().mockResolvedValue(wallet),
    applySettlement: gatedWalletMock({ chargedMicroUsd: 0n }),
  };
  const usage = {
    markFinalized: vi.fn().mockResolvedValue(1),
    findByReservationId: vi.fn(),
    createReservation: vi.fn().mockResolvedValue(record(0n)),
    findOpenPaygReservation: vi.fn().mockResolvedValue(null),
  };
  const manager = new CreditReservationManager(
    {
      getClient: vi.fn().mockReturnValue({
        eval: vi.fn().mockResolvedValue([1, '', '0', '0']),
        mget: vi.fn().mockResolvedValue([null, null]),
      }),
    } as unknown as RedisService,
    wallets as never,
    {
      ensureCurrentPeriod: vi.fn().mockResolvedValue({ wallet, availableMicroUsd: RICH }),
    } as never,
    rates,
    { getPolicy: vi.fn().mockResolvedValue({ GEMINI: true }) } as never,
    { isEnabled: vi.fn().mockResolvedValue(true), get: vi.fn().mockResolvedValue(null) } as never,
    usage as never,
    { findUserById: vi.fn().mockResolvedValue({ id: 'user-1', role: UserRole.USER }) } as never,
    { publishBalanceState: vi.fn().mockResolvedValue(undefined) } as never,
    {
      findReservationAttribution: vi
        .fn()
        .mockResolvedValue({ surface: PaygSurface.CHAT, workflow: null }),
    } as never,
    { resolvePolicy: vi.fn().mockResolvedValue(null) } as never,
    { resolve: vi.fn().mockResolvedValue(PaygBillingMode.PAYG) } as never,
    {
      spendCeilingMicroUsd: vi.fn().mockResolvedValue(undefined),
      settleForReservation: vi.fn().mockResolvedValue(undefined),
    } as never,
    { resolve: vi.fn().mockResolvedValue(null) } as never,
    createDefaultSettingsReader(),
    { book: vi.fn().mockResolvedValue(null) } as never,
    {
      assertUnderCeiling: vi.fn(),
      isReached: vi.fn().mockResolvedValue(false),
      isTokenWindowShort: vi.fn().mockResolvedValue(false),
    } as never,
  );
  return { manager, wallets, usage };
};

describe('PAYG credit: the long-prompt price tier', () => {
  beforeEach(() => {
    vi.mocked(httpRequest).mockReset();
    vi.mocked(httpRequest).mockResolvedValue({ ok: true, status: 200, data: ROUTING_ANSWER });
  });

  const run = async (
    reservedPrompt: number,
    measuredPrompt: number,
  ): Promise<{ held: bigint; charged: bigint }> => {
    const { manager, wallets, usage } = build();
    const hold = await manager.reserve({
      userId: 'user-1',
      requestId: 'req-1',
      provider: 'GEMINI',
      model: 'gemini-3.1-pro-preview',
      surface: PaygSurface.CHAT,
      workflow: null,
      promptTokens: reservedPrompt,
      cachedPromptTokens: 0,
      requestedMaxOutputTokens: 2_000,
    });
    const split = (
      wallets.applyHold.mock.calls[0]?.[0] as {
        split: { grantMicroUsd: bigint; purchasedMicroUsd: bigint };
      }
    ).split;
    const held = split.grantMicroUsd + split.purchasedMicroUsd;
    usage.findByReservationId.mockResolvedValue(record(held));
    await manager.finalize({
      reservationId: 'res-1',
      promptTokens: measuredPrompt,
      completionTokens: (hold as { maxOutputTokens: number }).maxOutputTokens,
      cachedPromptTokens: 0,
      reasoningTokens: 0,
      toolCalls: 0,
      searchCalls: 0,
    });
    const charged = (wallets.applySettlement.mock.calls[0]?.[0] as { actualMicroUsd: bigint })
      .actualMicroUsd;
    return { held, charged };
  };

  it('holds and charges a 300,000-token prompt at the tier', async () => {
    const { held, charged } = await run(300_000, 300_000);
    expect(held).toBe(1_200_000n + 36_000n);
    expect(charged).toBe(1_200_000n + 36_000n);
  });

  it('keeps the base price for a short prompt, with the same hold as before', async () => {
    const { held, charged } = await run(10_000, 10_000);
    expect(held).toBe(20_000n + 24_000n);
    expect(charged).toBe(held);
  });

  it('covers a prompt that was estimated just under the threshold and measured over it', async () => {
    // 185,000 estimated at four characters per token, 215,000 measured by Google.
    const { held, charged } = await run(185_000, 215_000);
    expect(charged).toBe(860_000n + 36_000n);
    // Inside the margin the hold already used the tier rates; only the extra tokens are unheld,
    // where a base-rate hold would have covered less than half.
    expect(held).toBe(740_000n + 36_000n);
    expect(held * 100n).toBeGreaterThan(charged * 80n);
  });

  it('is never below the charge for the same counts around the threshold', async () => {
    for (const prompt of [159_000, 161_000, 199_999, 200_000, 200_001, 900_000]) {
      const { held, charged } = await run(prompt, prompt);
      expect(held >= charged, String(prompt)).toBe(true);
    }
  });
});
