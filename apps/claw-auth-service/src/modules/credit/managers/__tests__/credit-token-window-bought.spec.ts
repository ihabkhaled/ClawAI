import { beforeEach, describe, expect, it, type Mock, vi } from 'vitest';
import { ModelCostClass, PaygSurface, UserRole } from '@claw/shared-types';

import { type PlansRepository } from '../../../plans/repositories/plans.repository';
import { type QuotaService } from '../../../quota/services/quota.service';
import { createLoadedSettingsReader } from '../../../tunable-settings/__tests__/support/settings-reader.helper';
import { CreditPlanCeilingService } from '../../services/credit-plan-ceiling.service';
import { type CreditReserveInput, type PaygRateSnapshot } from '../../types/credit.types';
import { CreditReservationManager } from '../credit-reservation.manager';

// Past a used-up token window a call is paid from the user's BOUGHT credit only. Real manager and real ceiling
// service. $1/M input, $10/M output: 100_000 output = $1.

const DOLLAR = 1_000_000n;

const rateSnapshot = (over: Partial<PaygRateSnapshot> = {}): PaygRateSnapshot => ({
  rates: {
    provider: 'OLLAMA_CLOUD',
    model: 'gpt-oss:120b',
    version: 1,
    currency: 'USD',
    inputPerMillionMicroUsd: 1_000_000,
    outputPerMillionMicroUsd: 10_000_000,
    cachedInputPerMillionMicroUsd: null,
    cacheWritePerMillionMicroUsd: null,
    reasoningPerMillionMicroUsd: null,
    imagePerUnitMicroUsd: null,
    audioPerUnitMicroUsd: null,
    videoPerUnitMicroUsd: null,
    toolCallPerUnitMicroUsd: null,
    searchCallPerUnitMicroUsd: null,
    ttsPerCharacterMicroUsd: null,
    costClass: ModelCostClass.STANDARD,
    isAdminOverride: false,
    effectiveFrom: '2026-12-24T00:00:00.000Z',
    lastVerifiedAt: null,
    source: 'SEED',
  },
  isPriced: true,
  isLocalComputeFallback: false,
  isFallbackRate: false,
  ...over,
});

const input = (over: Partial<CreditReserveInput> = {}): CreditReserveInput => ({
  userId: 'user-1',
  requestId: 'req-1',
  provider: 'OPENAI',
  model: 'gpt-5',
  surface: PaygSurface.CHAT,
  workflow: null,
  promptTokens: 0,
  cachedPromptTokens: 0,
  requestedMaxOutputTokens: 100_000,
  ...over,
});

const used = (tokens: number) => ({
  windows: [{ window: 'DAY', limit: 1_000, used: tokens }],
});

describe('CreditReservationManager: bought credit past a used-up token window', () => {
  let wallet: { grantMicroUsd: bigint; purchasedMicroUsd: bigint; reservedMicroUsd: bigint };
  let client: { eval: Mock; mget: Mock };
  let wallets: { applyHold: Mock; applyRelease: Mock; applySettlement: Mock };
  let usage: {
    findOpenPaygReservation: Mock;
    findOpenPlatformReservation: Mock;
    findByReservationId: Mock;
    markFinalized: Mock;
    createReservation: Mock;
  };
  let threadBudgets: { spendCeilingMicroUsd: Mock };
  let rates: { findRate: Mock };
  let quota: { isProviderCostReached: Mock; getSnapshot: Mock };
  let plan: Record<string, unknown>;
  let charging: { isEnabled: Mock; get: Mock };
  let policy: { getPolicy: Mock };
  let freeAllowance: { resolvePolicy: Mock; tryAdmit: Mock };
  let users: { findUserById: Mock };
  let manager: CreditReservationManager;

  beforeEach(async () => {
    wallet = { grantMicroUsd: 5n * DOLLAR, purchasedMicroUsd: 3n * DOLLAR, reservedMicroUsd: 0n };
    client = {
      eval: vi.fn().mockResolvedValue([1, '', '0', '0']),
      mget: vi.fn().mockResolvedValue([null, null]),
    };
    const held = {
      id: 'w',
      grantMicroUsd: 10n ** 15n,
      purchasedMicroUsd: 10n ** 15n,
      reservedMicroUsd: 0n,
    };
    wallets = {
      applyHold: vi.fn().mockResolvedValue(held),
      applyRelease: vi.fn(),
      applySettlement: vi.fn(),
    };
    usage = {
      findOpenPaygReservation: vi.fn().mockResolvedValue(null),
      findOpenPlatformReservation: vi.fn().mockResolvedValue(null),
      findByReservationId: vi.fn(),
      markFinalized: vi.fn().mockResolvedValue(1),
      createReservation: vi.fn().mockResolvedValue({ id: 'row-1' }),
    };
    rates = { findRate: vi.fn().mockResolvedValue(rateSnapshot()) };
    quota = {
      isProviderCostReached: vi.fn().mockResolvedValue(false),
      getSnapshot: vi.fn().mockResolvedValue(used(1_000)),
    };
    plan = { isDefault: false, dailyTokenQuota: 1_000, monthlyTokenQuota: null };
    charging = { isEnabled: vi.fn().mockResolvedValue(true), get: vi.fn().mockResolvedValue(null) };
    policy = { getPolicy: vi.fn().mockResolvedValue({ OPENAI: false, GEMINI: true }) };
    freeAllowance = { resolvePolicy: vi.fn().mockResolvedValue(null), tryAdmit: vi.fn() };
    threadBudgets = { spendCeilingMicroUsd: vi.fn().mockResolvedValue(undefined) };
    users = { findUserById: vi.fn().mockResolvedValue({ role: UserRole.USER }) };
    const plans = {
      findEffectiveForUser: vi.fn(async () => plan),
      findDefault: vi.fn(),
      findActiveTrialState: vi.fn(async () => plan['trial'] ?? null),
    };
    const ledger = {
      findReservationAttribution: vi.fn().mockResolvedValue(null),
      findFreeAllowanceCountsSlot: vi.fn().mockResolvedValue(null),
    };
    manager = new CreditReservationManager(
      { getClient: () => client } as never,
      wallets as never,
      {
        ensureCurrentPeriod: async () =>
          Promise.resolve({
            wallet,
            availableMicroUsd:
              wallet.grantMicroUsd + wallet.purchasedMicroUsd - wallet.reservedMicroUsd,
          }),
      } as never,
      rates as never,
      policy as never,
      charging as never,
      usage as never,
      users as never,
      { publishBalanceState: vi.fn() } as never,
      ledger as never,
      freeAllowance as never,
      { resolve: vi.fn().mockResolvedValue('METERED') } as never,
      threadBudgets as never,
      { resolve: vi.fn().mockResolvedValue(null) } as never,
      await createLoadedSettingsReader(),
      {} as never,
      new CreditPlanCeilingService(
        plans as unknown as PlansRepository,
        quota as unknown as QuotaService,
        charging as never,
      ),
    );
  });

  const heldFrom = (): unknown => usage.createReservation.mock.calls[0]?.[0];

  it.each(['OPENAI', 'GEMINI', 'OLLAMA_CLOUD'])(
    'holds a %s call on bought credit only, never on the plan grant',
    async (provider) => {
      await expect(manager.reserve(input({ provider }))).resolves.toMatchObject({ metered: true });
      expect(heldFrom()).toMatchObject({
        input: { creditGrantMicroUsd: 0n, creditPurchasedMicroUsd: DOLLAR },
      });
    },
  );

  it('ends the answer at what was bought when that runs out inside it', async () => {
    wallet.purchasedMicroUsd = DOLLAR / 2n;

    await expect(manager.reserve(input())).resolves.toMatchObject({
      metered: true,
      maxOutputTokens: 50_000,
    });
  });

  it.each([
    ['no bought credit is left', () => (wallet.purchasedMicroUsd = 0n)],
    ['the window has room', () => quota.getSnapshot.mockResolvedValue(used(900))],
  ])('takes no bought-only hold when %s', async (_label, arrange) => {
    arrange();

    await expect(manager.reserve(input())).resolves.toMatchObject({ metered: false });
    expect(usage.createReservation).not.toHaveBeenCalled();
  });

  it('pays a prompt larger than the tokens left from bought credit', async () => {
    quota.getSnapshot.mockResolvedValue(used(900));

    await expect(manager.reserve(input({ promptTokens: 500 }))).resolves.toMatchObject({
      metered: true,
    });
    expect(heldFrom()).toMatchObject({ input: { creditGrantMicroUsd: 0n } });
  });

  it('pays a Free user who bought credit the same way', async () => {
    plan.isDefault = true;

    await expect(manager.reserve(input())).resolves.toMatchObject({ metered: true });
  });

  it('refuses a model with no usable price instead of running it for free', async () => {
    rates.findRate.mockResolvedValue(rateSnapshot({ isPriced: false }));

    await expect(manager.reserve(input({ provider: 'OLLAMA_CLOUD' }))).rejects.toMatchObject({
      code: 'PAYG_MODEL_UNPRICED',
    });
  });

  it('changes nothing while credit charging is off', async () => {
    charging.isEnabled.mockResolvedValue(false);

    await expect(manager.reserve(input())).resolves.toMatchObject({ metered: false });
    expect(quota.getSnapshot).not.toHaveBeenCalled();
    expect(usage.createReservation).not.toHaveBeenCalled();
  });

  it('lets the answer in progress finish on plan credit once the bought credit is spent', async () => {
    wallet.purchasedMicroUsd = 0n;

    await expect(manager.reserve(input({ provider: 'GEMINI' }))).resolves.toMatchObject({
      metered: true,
    });
    expect(heldFrom()).toMatchObject({ input: { creditGrantMicroUsd: DOLLAR } });
  });

  it.each(['LLAMACPP', 'LOCAL'])(
    'never holds or pays for a cost-free %s call',
    async (provider) => {
      await expect(manager.reserve(input({ provider }))).resolves.toMatchObject({ metered: false });
      expect(usage.createReservation).not.toHaveBeenCalled();
    },
  );

  it('refuses when the price list has no row for the model', async () => {
    rates.findRate.mockResolvedValue(null);

    await expect(manager.reserve(input({ provider: 'OLLAMA_CLOUD' }))).rejects.toMatchObject({
      code: 'PAYG_PRICING_UNAVAILABLE',
    });
  });

  describe('a trial that is over', () => {
    beforeEach(() => {
      plan['trial'] = { isTrial: true, expiresAt: new Date(0) };
    });

    it('holds a paid call from bought credit only, though no window is short', async () => {
      const outcome = await manager.reserve(input({ requestedMaxOutputTokens: 1_000 }));

      expect(outcome).toMatchObject({ metered: true });
      expect(heldFrom()).toMatchObject({ input: { creditGrantMicroUsd: 0n } });
    });

    it('refuses once no bought credit is left, whatever the plan grant holds', async () => {
      wallet.purchasedMicroUsd = 0n;

      await expect(manager.reserve(input())).rejects.toThrow();
      expect(wallets.applyHold).not.toHaveBeenCalled();
    });

    it('refuses a connector credit does not pay', async () => {
      rates.findRate.mockResolvedValue(
        rateSnapshot({ isPriced: false, isLocalComputeFallback: true }),
      );

      await expect(
        manager.reserve(input({ provider: 'OLLAMA_CLOUD', model: 'gpt-oss:120b' })),
      ).rejects.toThrow();
    });

    it.each([
      ['a cloud call', {}],
      ['a local call', { provider: 'OLLAMA', model: 'llama3' }],
      ['a Threads call', { surface: PaygSurface.THREADS }],
    ])('changes nothing for %s while charging is off', async (_label, over) => {
      charging.isEnabled.mockResolvedValue(false);

      await expect(manager.reserve(input(over))).resolves.toMatchObject({ metered: false });
    });
  });
});
