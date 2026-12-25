import { beforeEach, describe, expect, it, type Mock, vi } from 'vitest';
import { BillingErrorCode, ModelCostClass, PaygSurface, UserRole } from '@claw/shared-types';

import { type PlansRepository } from '../../../plans/repositories/plans.repository';
import { type QuotaService } from '../../../quota/services/quota.service';
import { createLoadedSettingsReader } from '../../../tunable-settings/__tests__/support/settings-reader.helper';
import { CreditPlanCeilingService } from '../../services/credit-plan-ceiling.service';
import { type CreditReserveInput, type PaygRateSnapshot } from '../../types/credit.types';
import { CreditReservationManager } from '../credit-reservation.manager';

// Past the plan's monthly money limit (REQ-QUOTA-001) a call the platform would pay is taken from the user's
// BOUGHT credit only. Real manager and real ceiling service. $1/M input, $10/M output: 100_000 output = $1.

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

describe('CreditReservationManager: bought credit past the plan monthly money limit', () => {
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
  let quota: { isProviderCostReached: Mock };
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
    quota = { isProviderCostReached: vi.fn().mockResolvedValue(true) };
    policy = { getPolicy: vi.fn().mockResolvedValue({ OPENAI: false, GEMINI: true }) };
    freeAllowance = { resolvePolicy: vi.fn().mockResolvedValue(null), tryAdmit: vi.fn() };
    threadBudgets = { spendCeilingMicroUsd: vi.fn().mockResolvedValue(undefined) };
    users = { findUserById: vi.fn().mockResolvedValue({ role: UserRole.USER }) };
    const plans = {
      findActiveTrialState: vi.fn().mockResolvedValue(null),
      findEffectiveForUser: vi.fn().mockResolvedValue({ monthlyProviderCostCeilingMicroUsd: 1n }),
      findDefault: vi.fn(),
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
      { isEnabled: vi.fn().mockResolvedValue(true), get: vi.fn().mockResolvedValue(null) } as never,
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
        {} as never,
      ),
    );
  });

  const refusedWith = async (call: Promise<unknown>, code: BillingErrorCode): Promise<void> => {
    await expect(call).rejects.toMatchObject({ code });
  };

  describe.each(['OPENAI', 'OLLAMA', 'OLLAMA_CLOUD'])(
    'a call with no credit hold before the limit (%s)',
    (provider) => {
      it('is held on bought credit only, never on the plan grant', async () => {
        const result = await manager.reserve(input({ provider }));
        expect(result).toMatchObject({ metered: true });
        expect(usage.createReservation.mock.calls[0]?.[0]).toMatchObject({
          input: { creditGrantMicroUsd: 0n, creditPurchasedMicroUsd: DOLLAR },
        });
      });

      it('is refused with the limit code when only the plan grant is left', async () => {
        wallet.purchasedMicroUsd = 0n;
        await refusedWith(
          manager.reserve(input({ provider })),
          BillingErrorCode.PROVIDER_COST_BUDGET_EXCEEDED,
        );
        expect(usage.createReservation).not.toHaveBeenCalled();
      });

      it('takes no hold below the limit', async () => {
        quota.isProviderCostReached.mockResolvedValue(false);
        await expect(manager.reserve(input({ provider }))).resolves.toMatchObject({
          metered: false,
        });
        expect(usage.createReservation).not.toHaveBeenCalled();
      });

      it('takes no hold from an administrator', async () => {
        users.findUserById.mockResolvedValue({ role: UserRole.ADMIN });
        await expect(manager.reserve(input({ provider }))).resolves.toMatchObject({
          metered: false,
        });
        expect(usage.createReservation).not.toHaveBeenCalled();
      });
    },
  );

  it('clamps the answer to what was bought, however large the grant is', async () => {
    wallet.purchasedMicroUsd = DOLLAR / 2n;
    await expect(manager.reserve(input())).resolves.toMatchObject({
      metered: true,
      maxOutputTokens: 50_000,
    });
  });

  it('leaves out the bought credit that open holds already took', async () => {
    client.mget.mockResolvedValue(['0', (3n * DOLLAR - DOLLAR / 2n).toString()]);
    wallet.reservedMicroUsd = 3n * DOLLAR - DOLLAR / 2n;
    wallet.grantMicroUsd = 0n;
    await expect(manager.reserve(input())).resolves.toMatchObject({ maxOutputTokens: 50_000 });
  });

  it('answers with the limit code when a parallel call took the last of it', async () => {
    client.eval.mockResolvedValue([0, 'CREDIT_PURCHASED', '0', '0']);
    await refusedWith(manager.reserve(input()), BillingErrorCode.PROVIDER_COST_BUDGET_EXCEEDED);
    expect(usage.createReservation).not.toHaveBeenCalled();
  });

  // Chat sends the Ollama connector as OLLAMA, the router sends it as OLLAMA_CLOUD: one provider, one treatment.
  it.each(['OLLAMA', 'OLLAMA_CLOUD', 'ollama_cloud'])(
    'neither refuses nor charges Ollama cloud with no published price (%s)',
    async (provider) => {
      rates.findRate.mockResolvedValue(rateSnapshot({ isPriced: false, isFallbackRate: true }));
      await expect(manager.reserve(input({ provider }))).resolves.toEqual({
        metered: false,
        reason: 'NOT_PAYG',
        maxOutputTokens: 100_000,
      });
      expect(usage.createReservation).not.toHaveBeenCalled();
    },
  );

  it.each(['OLLAMA', 'OLLAMA_CLOUD'])(
    'settles the bought hold of %s at the same published price',
    async (provider) => {
      wallets.applySettlement.mockResolvedValue({ chargedMicroUsd: DOLLAR / 2n });
      Object.assign(threadBudgets, { settleForReservation: vi.fn() });
      Object.assign(wallets, {
        ensure: async () => Promise.resolve({ id: 'wallet-1', ...wallet }),
      });
      const held = await manager.reserve(input({ provider }));
      usage.findByReservationId.mockResolvedValue({
        ...usage.createReservation.mock.calls[0]?.[0].input,
        reservationId: held.metered ? held.reservationId : '',
        state: 'RESERVED',
        isFreeAllowance: false,
      });
      await manager.finalize({
        reservationId: held.metered ? held.reservationId : '',
        promptTokens: 0,
        completionTokens: 50_000,
        cachedPromptTokens: 0,
        reasoningTokens: 0,
        toolCalls: 0,
        searchCalls: 0,
      });
      expect(wallets.applySettlement.mock.calls[0]?.[0]).toMatchObject({
        actualMicroUsd: DOLLAR / 2n,
        held: { grantMicroUsd: 0n, purchasedMicroUsd: DOLLAR },
      });
    },
  );

  it.each(['LOCAL', 'LLAMACPP'])('never holds, refuses or charges %s', async (provider) => {
    wallet.purchasedMicroUsd = 0n;
    await expect(manager.reserve(input({ provider }))).resolves.toMatchObject({ metered: false });
    expect(quota.isProviderCostReached).not.toHaveBeenCalled();
    expect(rates.findRate).not.toHaveBeenCalled();
    expect(usage.createReservation).not.toHaveBeenCalled();
  });

  it('refuses when the price lookup is down, never guessing', async () => {
    rates.findRate.mockResolvedValue(null);
    await refusedWith(
      manager.reserve(input({ provider: 'OLLAMA' })),
      BillingErrorCode.PAYG_PRICING_UNAVAILABLE,
    );
  });

  it('refuses media whose price is unknown: past the limit it would be free without end', async () => {
    rates.findRate.mockResolvedValue(rateSnapshot({ isPriced: false, isFallbackRate: true }));
    await refusedWith(
      manager.reserve(input({ provider: 'VIDEO_GROK', surface: PaygSurface.VIDEO })),
      BillingErrorCode.PAYG_MODEL_UNPRICED,
    );
  });

  it('refuses an unpriced paid model as before', async () => {
    rates.findRate.mockResolvedValue(rateSnapshot({ isPriced: false }));
    await refusedWith(manager.reserve(input()), BillingErrorCode.PAYG_MODEL_UNPRICED);
  });

  describe('a connector billed in credit', () => {
    const gemini = input({ provider: 'GEMINI', model: 'gemini-pro' });

    it('gives no free allowance request past the limit: capped with nothing bought is refused', async () => {
      freeAllowance.resolvePolicy.mockResolvedValue({ limit: 10 });
      wallet.purchasedMicroUsd = 0n;
      await expect(manager.reserve(gemini)).rejects.toMatchObject({
        code: BillingErrorCode.PROVIDER_COST_BUDGET_EXCEEDED,
      });
      expect(freeAllowance.tryAdmit).not.toHaveBeenCalled();
    });

    it('is refused past the limit when only the plan grant is left, on a plan with no request cap too', async () => {
      wallet.purchasedMicroUsd = 0n;
      await refusedWith(manager.reserve(gemini), BillingErrorCode.PROVIDER_COST_BUDGET_EXCEEDED);
      expect(usage.createReservation).not.toHaveBeenCalled();
    });

    it('is held on bought credit only past the limit, the plan grant stays', async () => {
      await expect(manager.reserve(gemini)).resolves.toMatchObject({ metered: true });
      expect(usage.createReservation.mock.calls[0]?.[0]).toMatchObject({
        input: { creditGrantMicroUsd: 0n, creditPurchasedMicroUsd: DOLLAR },
      });
    });

    it('spends the plan grant first below the limit, as before', async () => {
      quota.isProviderCostReached.mockResolvedValue(false);
      await expect(manager.reserve(gemini)).resolves.toMatchObject({ metered: true });
      expect(usage.createReservation.mock.calls[0]?.[0]).toMatchObject({
        input: { creditGrantMicroUsd: DOLLAR, creditPurchasedMicroUsd: 0n },
      });
    });

    it('keeps the spend cap of a Threads job when the bought credit is larger', async () => {
      threadBudgets.spendCeilingMicroUsd.mockResolvedValue(Number(DOLLAR / 2n));
      await expect(
        manager.reserve({ ...gemini, threadJobBudgetId: 'budget-1' }),
      ).resolves.toMatchObject({ maxOutputTokens: 50_000 });
    });
  });

  // A picture, clip or voice the platform pays has one cost record, opened by the reserve. Whatever goes wrong
  // afterwards, it must never read as a free call, and must never tell the user what the platform paid.
  describe('the cost record of a call the platform pays', () => {
    const PER_SECOND = 100_000;
    const HELD_COST = BigInt(4 * PER_SECOND);
    const clip = input({
      surface: PaygSurface.VIDEO,
      model: 'video-model',
      videoSeconds: 4,
      requestedMaxOutputTokens: 1,
    });
    const priced = (): PaygRateSnapshot => {
      const { rates: card, ...rest } = rateSnapshot();
      return {
        ...rest,
        rates: {
          ...card,
          inputPerMillionMicroUsd: null,
          outputPerMillionMicroUsd: null,
          videoPerUnitMicroUsd: PER_SECOND,
        },
      };
    };
    const settle = (over: Record<string, unknown> = {}): Parameters<typeof manager.finalize>[0] =>
      ({
        reservationId: 'hold-1',
        promptTokens: 0,
        completionTokens: 0,
        cachedPromptTokens: 0,
        reasoningTokens: 0,
        toolCalls: 0,
        searchCalls: 0,
        ...over,
      }) as Parameters<typeof manager.finalize>[0];

    beforeEach(() => {
      quota.isProviderCostReached.mockResolvedValue(false);
      rates.findRate.mockResolvedValue(priced());
      usage.findByReservationId.mockResolvedValue({
        reservationId: 'hold-1',
        userId: 'user-1',
        provider: 'OPENAI',
        model: 'video-model',
        isPayg: false,
        isFreeAllowance: false,
        state: 'RESERVED',
        creditGrantMicroUsd: 0n,
        creditPurchasedMicroUsd: 0n,
        estimatedCostMicroUsd: HELD_COST,
      });
    });

    it('carries the expected cost from the start, without the media margin', async () => {
      await expect(manager.reserve(clip)).resolves.toMatchObject({
        metered: true,
        heldMicroUsd: 0,
      });
      expect(usage.createReservation.mock.calls[0]?.[0]).toMatchObject({
        input: { isPayg: false, estimatedCostMicroUsd: HELD_COST },
      });
    });

    it.each([
      ['the price lookup is down at settlement', null, { videoSeconds: 4 }],
      ['the caller reports no seconds', 'priced', {}],
    ])('keeps the expected cost when %s, never 0', async (_name, rate, units) => {
      rates.findRate.mockResolvedValue(rate === null ? null : priced());
      await expect(manager.finalize(settle(units))).resolves.toMatchObject({ settled: true });
      expect(usage.markFinalized.mock.calls[0]?.[0]).toMatchObject({
        actualCostMicroUsd: HELD_COST,
      });
    });

    it('records the measured cost, and no figure the user could read it from', async () => {
      const outcome = await manager.finalize(settle({ videoSeconds: 3 }));
      const row = usage.markFinalized.mock.calls[0]?.[0] as Record<string, unknown>;
      expect(row['actualCostMicroUsd']).toBe(BigInt(3 * PER_SECOND));
      // The user's own usage breakdown sums this column: the vendor cost must not be in it.
      expect(row['actualWeightedTokens']).toBe(0);
      expect(outcome).toEqual({ settled: true, billingMode: 'UNKNOWN' });
      expect(wallets.applySettlement).not.toHaveBeenCalled();
    });

    it('shows the user the tokens of a platform-paid text call, not its cost', async () => {
      rates.findRate.mockResolvedValue(rateSnapshot());
      await manager.finalize(
        settle({ promptTokens: 1_000, completionTokens: 200, cachedPromptTokens: 400 }),
      );
      expect(usage.markFinalized.mock.calls[0]?.[0]).toMatchObject({ actualWeightedTokens: 1_200 });
    });

    it('is written once however often the settlement is repeated', async () => {
      usage.markFinalized.mockResolvedValue(0);
      await expect(manager.finalize(settle({ videoSeconds: 4 }))).resolves.toMatchObject({
        settled: false,
      });
    });

    it('is opened once for a repeated request', async () => {
      usage.findOpenPlatformReservation.mockResolvedValue({ reservationId: 'hold-1' });
      await expect(manager.reserve(clip)).resolves.toMatchObject({ reservationId: 'hold-1' });
      expect(usage.createReservation).not.toHaveBeenCalled();
    });
  });
});
