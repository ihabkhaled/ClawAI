import { type Mock, vi } from 'vitest';
import {
  BillingErrorCode,
  ModelCostClass,
  PaygBillingMode,
  PaygSurface,
  UserRole,
} from '@claw/shared-types';

import { type CachedSettingsReader } from '@claw/shared-settings';

import { type RedisService } from '../../../../infrastructure/redis/redis.service';
import { type AuthRepository } from '../../../auth/repositories/auth.repository';
import { authSettingsRegistry } from '../../../tunable-settings/settings/auth.settings';
import {
  createLoadedSettingsReader,
  createSettingsReader,
  storedRow,
} from '../../../tunable-settings/__tests__/support/settings-reader.helper';
import { RESERVE_QUOTA_LUA } from '../../../quota/constants/quota-redis.constants';
import { type WeightedUsageRepository } from '../../../quota/repositories/weighted-usage.repository';
import { type SystemSettingService } from '../../../system-settings/services/system-setting.service';
import { type ConnectorPolicyClient } from '../../clients/connector-policy.client';
import { CREDIT_HOLD_SPLIT_TRIES } from '../../constants/credit.constants';
import { type ModelRateClient } from '../../clients/model-rate.client';
import { type CreditLedgerRepository } from '../../repositories/credit-ledger.repository';
import { type CreditBillingModeService } from '../../services/credit-billing-mode.service';
import { type CreditEventService } from '../../services/credit-event.service';
import { type CreditFreeAllowanceService } from '../../services/credit-free-allowance.service';
import { type CreditGrantService } from '../../services/credit-grant.service';
import { type CreditWalletService } from '../../services/credit-wallet.service';
import { type CreditReserveInput, type PaygRateSnapshot } from '../../types/credit.types';
import { CreditReservationManager } from '../credit-reservation.manager';
import { gatedWalletMock, movedCount } from './support/wallet-gate.helper';

// $1 per million input tokens, $10 per million output tokens — the only real
// rate shape in the repository, and the one the affordability numbers below are
// hand-computed from.
const PRICED_RATE: PaygRateSnapshot = {
  rates: {
    provider: 'OPENAI',
    model: 'gpt-5',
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
    effectiveFrom: '2026-08-29T00:00:00.000Z',
    lastVerifiedAt: null,
    source: 'SEED',
  },
  isPriced: true,
  isLocalComputeFallback: false,
  isFallbackRate: false,
};

const makeWallet = (overrides: Record<string, unknown> = {}) => ({
  id: 'wallet-1',
  userId: 'user-1',
  grantMicroUsd: 50_000n,
  purchasedMicroUsd: 0n,
  reservedMicroUsd: 0n,
  periodGrantMicroUsd: 300_000n,
  periodKey: '2026-08',
  grantResetsAt: new Date('2026-09-01T00:00:00.000Z'),
  lifetimeGrantedMicroUsd: 300_000n,
  lifetimePurchasedMicroUsd: 0n,
  lifetimeConsumedMicroUsd: 0n,
  createdAt: new Date(),
  updatedAt: new Date(),
  ...overrides,
});

const makeRecord = (overrides: Record<string, unknown> = {}) => ({
  id: 'row-1',
  userId: 'user-1',
  planId: null,
  subscriptionId: null,
  reservationId: 'res-1',
  requestId: 'req-1',
  provider: 'OPENAI',
  model: 'gpt-5',
  workflow: null,
  rawInputTokens: 0,
  rawCachedTokens: 0,
  rawCacheWriteTokens: 0,
  rawReasoningTokens: 0,
  rawOutputTokens: 0,
  toolCallCount: 0,
  isPayg: true,
  creditGrantMicroUsd: 50_000n,
  creditPurchasedMicroUsd: 0n,
  isFreeAllowance: false,
  weightedTokens: 0,
  estimatedCostMicroUsd: 0n,
  actualCostMicroUsd: null,
  currency: 'USD',
  state: 'RESERVED',
  dayKey: '2026-08-29',
  weekKey: '2026-W35',
  monthKey: '2026-08',
  billingPeriodKey: null,
  createdAt: new Date(),
  finalizedAt: null,
  ...overrides,
});

const DEFAULT_MAX_OUTPUT = 30_512;

const makeInput = (overrides: Partial<CreditReserveInput> = {}): CreditReserveInput => ({
  userId: 'user-1',
  requestId: 'req-1',
  provider: 'OPENAI',
  model: 'gpt-5',
  surface: PaygSurface.CHAT,
  workflow: null,
  promptTokens: 1000,
  cachedPromptTokens: 0,
  requestedMaxOutputTokens: DEFAULT_MAX_OUTPUT,
  ...overrides,
});

describe('CreditReservationManager', () => {
  let client: { eval: Mock; mget: Mock };
  let redis: { getClient: Mock };
  let wallets: {
    ensure: Mock;
    getBalances: Mock;
    applyHold: Mock;
    applyRelease: Mock;
    applySettlement: Mock;
    recordFreeAllowance: Mock;
  };
  let freeAllowance: { tryAdmit: Mock; giveBack: Mock; settleSpend: Mock; resolvePolicy: Mock };
  let grants: { ensureCurrentPeriod: Mock };
  let rates: { findRate: Mock; invalidate: Mock };
  let policy: { getPolicy: Mock };
  let settings: { isEnabled: Mock; get: Mock };
  let usage: {
    findOpenPaygReservation: Mock;
    hasChargedPaygRequest: Mock;
    findOpenPlatformReservation: Mock;
    createReservation: Mock;
    findByReservationId: Mock;
    markFinalized: Mock;
    markReleased: Mock;
    deleteByReservationId: Mock;
  };
  let users: { findUserById: Mock };
  let events: { publishBalanceState: Mock };
  let ledger: { findReservationAttribution: Mock; findFreeAllowanceCountsSlot: Mock };
  let billingModes: { resolve: Mock };
  let threadBudgets: { spendCeilingMicroUsd: Mock; settleForReservation: Mock };
  let planLimits: { resolve: Mock };
  let tunables: CachedSettingsReader;
  let lateSettles: { book: Mock };
  let manager: CreditReservationManager;

  const build = (): CreditReservationManager =>
    new CreditReservationManager(
      redis as unknown as RedisService,
      wallets as unknown as CreditWalletService,
      grants as unknown as CreditGrantService,
      rates as unknown as ModelRateClient,
      policy as unknown as ConnectorPolicyClient,
      settings as unknown as SystemSettingService,
      usage as unknown as WeightedUsageRepository,
      users as unknown as AuthRepository,
      events as unknown as CreditEventService,
      ledger as unknown as CreditLedgerRepository,
      freeAllowance as unknown as CreditFreeAllowanceService,
      billingModes as unknown as CreditBillingModeService,
      threadBudgets as never,
      planLimits as never,
      tunables,
      lateSettles as never,
      {
        assertUnderCeiling: vi.fn(),
        isReached: vi.fn().mockResolvedValue(false),
        isTokenWindowShort: vi.fn().mockResolvedValue(false),
      } as never,
    );

  beforeEach(async () => {
    tunables = await createLoadedSettingsReader();
    lateSettles = { book: vi.fn().mockResolvedValue(null) };
    client = {
      eval: vi.fn().mockResolvedValue([1, '', '0', '0']),
      mget: vi.fn().mockResolvedValue([null, null]),
    };
    redis = { getClient: vi.fn().mockReturnValue(client) };
    wallets = {
      ensure: vi.fn().mockResolvedValue(makeWallet()),
      getBalances: vi.fn().mockResolvedValue({
        wallet: makeWallet(),
        availableMicroUsd: 50_000n,
      }),
      applyHold: vi.fn().mockResolvedValue(makeWallet({ purchasedMicroUsd: 10n ** 12n })),
      applyRelease: gatedWalletMock(makeWallet()),
      applySettlement: gatedWalletMock({
        chargedMicroUsd: 21_000n,
        refundedMicroUsd: 29_000n,
        availableAfterMicroUsd: 29_000n,
        periodGrantMicroUsd: 300_000n,
      }),
      recordFreeAllowance: vi.fn().mockResolvedValue(makeWallet()),
    };
    // Default: the plan gives no free requests (no policy), so every existing case
    // below is exactly the credit-only behaviour it was written against.
    freeAllowance = {
      resolvePolicy: vi.fn().mockResolvedValue(null),
      tryAdmit: vi.fn().mockResolvedValue({ status: 'SPENT', limit: 0 }),
      giveBack: vi.fn().mockResolvedValue(undefined),
      settleSpend: vi.fn().mockResolvedValue(undefined),
    };
    grants = {
      ensureCurrentPeriod: vi.fn().mockResolvedValue({
        wallet: makeWallet(),
        availableMicroUsd: 50_000n,
      }),
    };
    rates = { findRate: vi.fn().mockResolvedValue(PRICED_RATE), invalidate: vi.fn() };
    policy = { getPolicy: vi.fn().mockResolvedValue({ OPENAI: true }) };
    settings = { isEnabled: vi.fn().mockResolvedValue(true), get: vi.fn().mockResolvedValue(null) };
    usage = {
      findOpenPaygReservation: vi.fn().mockResolvedValue(null),
      hasChargedPaygRequest: vi.fn().mockResolvedValue(false),
      findOpenPlatformReservation: vi.fn().mockResolvedValue(null),
      createReservation: vi.fn().mockResolvedValue(makeRecord()),
      findByReservationId: vi.fn().mockResolvedValue(makeRecord()),
      markFinalized: vi.fn().mockResolvedValue(1),
      markReleased: vi.fn().mockResolvedValue(1),
      deleteByReservationId: vi.fn().mockResolvedValue(undefined),
    };
    users = { findUserById: vi.fn().mockResolvedValue({ id: 'user-1', role: UserRole.USER }) };
    events = { publishBalanceState: vi.fn().mockResolvedValue(undefined) };
    ledger = {
      findReservationAttribution: vi
        .fn()
        .mockResolvedValue({ surface: PaygSurface.CHAT, workflow: null }),
      findFreeAllowanceCountsSlot: vi.fn().mockResolvedValue(true),
    };
    billingModes = { resolve: vi.fn().mockResolvedValue(PaygBillingMode.PAYG) };
    threadBudgets = {
      spendCeilingMicroUsd: vi.fn().mockResolvedValue(undefined),
      settleForReservation: vi.fn().mockResolvedValue(undefined),
    };
    planLimits = { resolve: vi.fn().mockResolvedValue(null) };
    manager = build();
  });

  // Every unmetered answer carries the ceiling the caller asked for. This is
  // not decoration: `PaygMeter` reads `maxOutputTokens` off EVERY outcome
  // without branching on `metered`, and when this field was missing the client
  // treated the reply as malformed and failed CLOSED. With the kill switch off
  // — the default — that refused every paid model on the whole install.
  describe('classification short-circuits', () => {
    it('meters nothing while the kill switch is off', async () => {
      settings['isEnabled'].mockResolvedValue(false);
      const outcome = await manager.reserve(makeInput());
      expect(outcome).toEqual({
        metered: false,
        reason: 'METERING_DISABLED',
        maxOutputTokens: DEFAULT_MAX_OUTPUT,
      });
      // The switch is read once, before anything else — no wallet read, no
      // price lookup, no Redis round trip.
      expect(rates['findRate']).not.toHaveBeenCalled();
      expect(grants['ensureCurrentPeriod']).not.toHaveBeenCalled();
    });

    it('never meters a local provider', async () => {
      const outcome = await manager.reserve(makeInput({ provider: 'OLLAMA' }));
      expect(outcome).toEqual({
        metered: false,
        reason: 'NOT_PAYG',
        maxOutputTokens: DEFAULT_MAX_OUTPUT,
      });
      expect(rates['findRate']).not.toHaveBeenCalled();
    });

    it('never meters llama.cpp either', async () => {
      const outcome = await manager.reserve(makeInput({ provider: 'LLAMACPP' }));
      expect(outcome).toEqual({
        metered: false,
        reason: 'NOT_PAYG',
        maxOutputTokens: DEFAULT_MAX_OUTPUT,
      });
    });

    it('lets an administrator through without touching the wallet', async () => {
      users['findUserById'].mockResolvedValue({ id: 'admin-1', role: UserRole.ADMIN });
      const outcome = await manager.reserve(makeInput());
      expect(outcome).toEqual({
        metered: false,
        reason: 'ADMIN_BYPASS',
        maxOutputTokens: DEFAULT_MAX_OUTPUT,
      });
      expect(wallets['applyHold']).not.toHaveBeenCalled();
    });

    it('honours an administrator switching PAYG off for a provider', async () => {
      policy['getPolicy'].mockResolvedValue({ OPENAI: false });
      const outcome = await manager.reserve(makeInput());
      expect(outcome).toEqual({
        metered: false,
        reason: 'NOT_PAYG',
        maxOutputTokens: DEFAULT_MAX_OUTPUT,
      });
    });
  });

  // ADR-197: a request the platform pays for is held to the plan's per-call limits.
  describe('plan per-call limits', () => {
    const FREE_LIMITS = { maxInputTokens: 16_000, maxOutputTokens: 2_000, maxCostMicroUsd: 30_000 };

    beforeEach(() => {
      // PAYG off for OPENAI: the platform pays, so the call is unmetered.
      policy['getPolicy'].mockResolvedValue({ OPENAI: false });
      planLimits.resolve.mockResolvedValue(FREE_LIMITS);
      manager = build();
    });

    it('clamps the output ceiling of a platform-paid call and stays unmetered', async () => {
      const outcome = await manager.reserve(makeInput({ promptTokens: 500 }));
      expect(outcome).toMatchObject({ metered: false, reason: 'NOT_PAYG' });
      expect((outcome as { maxOutputTokens: number }).maxOutputTokens).toBeLessThanOrEqual(2_000);
      expect(wallets['applyHold']).not.toHaveBeenCalled();
    });

    it('refuses a prompt longer than the plan accepts, with the plan-limit code and no figure', async () => {
      const error = await manager
        .reserve(makeInput({ promptTokens: 16_001 }))
        .catch((e: unknown) => e);
      expect(error).toMatchObject({ code: BillingErrorCode.PLAN_CALL_LIMIT_EXCEEDED });
      const body = (error as { getResponse: () => { details: unknown } }).getResponse();
      expect(body.details).toEqual({ availableMicroUsd: 0, requiredMicroUsd: null });
    });

    it('refuses when the prompt alone costs more than the per-call cap', async () => {
      planLimits.resolve.mockResolvedValue({
        ...FREE_LIMITS,
        maxInputTokens: null,
        maxCostMicroUsd: 1,
      });
      await expect(manager.reserve(makeInput({ promptTokens: 5_000 }))).rejects.toMatchObject({
        code: BillingErrorCode.PLAN_CALL_LIMIT_EXCEEDED,
      });
    });

    it('also limits a call while metering is switched off', async () => {
      settings['isEnabled'].mockResolvedValue(false);
      await expect(manager.reserve(makeInput({ promptTokens: 16_001 }))).rejects.toMatchObject({
        code: BillingErrorCode.PLAN_CALL_LIMIT_EXCEEDED,
      });
    });

    it('never limits an administrator', async () => {
      users['findUserById'].mockResolvedValue({ id: 'admin-1', role: UserRole.ADMIN });
      const outcome = await manager.reserve(makeInput({ promptTokens: 500_000 }));
      expect(outcome).toMatchObject({
        reason: 'ADMIN_BYPASS',
        maxOutputTokens: DEFAULT_MAX_OUTPUT,
      });
      expect(planLimits.resolve).not.toHaveBeenCalled();
    });

    it('never limits an administrator while metering is switched off', async () => {
      settings['isEnabled'].mockResolvedValue(false);
      users['findUserById'].mockResolvedValue({ id: 'admin-1', role: UserRole.ADMIN });
      const outcome = await manager.reserve(makeInput({ promptTokens: 500_000 }));
      expect(outcome).toMatchObject({
        metered: false,
        reason: 'METERING_DISABLED',
        maxOutputTokens: DEFAULT_MAX_OUTPUT,
      });
      expect(planLimits.resolve).not.toHaveBeenCalled();
    });

    it('never limits a local provider, which costs nothing', async () => {
      const outcome = await manager.reserve(
        makeInput({ provider: 'OLLAMA', promptTokens: 500_000 }),
      );
      expect(outcome).toMatchObject({ reason: 'NOT_PAYG', maxOutputTokens: DEFAULT_MAX_OUTPUT });
      expect(planLimits.resolve).not.toHaveBeenCalled();
    });

    it('changes nothing for a plan with no limits', async () => {
      planLimits.resolve.mockResolvedValue({
        maxInputTokens: null,
        maxOutputTokens: null,
        maxCostMicroUsd: null,
      });
      const outcome = await manager.reserve(makeInput({ promptTokens: 500_000 }));
      expect(outcome).toMatchObject({ maxOutputTokens: DEFAULT_MAX_OUTPUT });
    });

    it('applies only the token limits to a model with no usable price', async () => {
      rates['findRate'].mockResolvedValue(null);
      const outcome = await manager.reserve(makeInput({ promptTokens: 500 }));
      expect((outcome as { maxOutputTokens: number }).maxOutputTokens).toBe(2_000);
    });

    it('does not apply to a call paid from the credit wallet', async () => {
      policy['getPolicy'].mockResolvedValue({ OPENAI: true });
      manager = build();
      await manager.reserve(makeInput({ promptTokens: 16_001 }));
      expect(planLimits.resolve).not.toHaveBeenCalled();
    });
  });

  describe('pricing failures fail CLOSED', () => {
    it('refuses with PAYG_PRICING_UNAVAILABLE when routing is unreachable and the cache is cold', async () => {
      rates['findRate'].mockResolvedValue(null);
      await expect(manager.reserve(makeInput())).rejects.toMatchObject({
        code: BillingErrorCode.PAYG_PRICING_UNAVAILABLE,
      });
      expect(wallets['applyHold']).not.toHaveBeenCalled();
    });

    it('refuses an unpriced model rather than serving it for free', async () => {
      rates['findRate'].mockResolvedValue({ ...PRICED_RATE, isPriced: false });
      await expect(manager.reserve(makeInput())).rejects.toMatchObject({
        code: BillingErrorCode.PAYG_MODEL_UNPRICED,
      });
    });

    // Risk 7: a row with only a per-picture, per-second or per-character price has NO token price, and the
    // token maths would price a chat call on it at 0.
    describe('a model priced only per unit', () => {
      const perUnitOnly = {
        ...PRICED_RATE,
        rates: {
          ...PRICED_RATE.rates,
          inputPerMillionMicroUsd: null,
          outputPerMillionMicroUsd: null,
          imagePerUnitMicroUsd: 40_000,
        },
      };

      it('is refused as unpriced when a chat call uses tokens on it, never priced at 0', async () => {
        rates['findRate'].mockResolvedValue(perUnitOnly);
        await expect(manager.reserve(makeInput())).rejects.toMatchObject({
          code: BillingErrorCode.PAYG_MODEL_UNPRICED,
        });
        expect(wallets['applyHold']).not.toHaveBeenCalled();
        expect(usage['createReservation']).not.toHaveBeenCalled();
      });

      it('still serves a picture call on it (counted units, IMAGE surface)', async () => {
        rates['findRate'].mockResolvedValue(perUnitOnly);
        const outcome = await manager.reserve(
          makeInput({ surface: PaygSurface.IMAGE, promptTokens: 0, imageUnits: 1 }),
        );
        expect(outcome.metered).toBe(true);
      });

      it('finalize of a token call on it charges the hold, never records the call as free', async () => {
        rates['findRate'].mockResolvedValue(perUnitOnly);
        await manager.finalize({
          reservationId: 'res-1',
          promptTokens: 1000,
          completionTokens: 2000,
          cachedPromptTokens: 0,
          reasoningTokens: 0,
          toolCalls: 0,
          searchCalls: 0,
        });
        const settle = wallets['applySettlement'].mock.calls[0]?.[0] as { actualMicroUsd: bigint };
        expect(settle.actualMicroUsd).toBe(50_000n);
      });
    });

    // routing-service answers a LOCAL provider with `isPriced: true` at a rate
    // of zero. A metered provider resolving through that path would be billed
    // nothing at all, so it is refused here instead.
    it('refuses a PAYG provider that resolved through the local-compute zero-rate fallback', async () => {
      rates['findRate'].mockResolvedValue({
        ...PRICED_RATE,
        isLocalComputeFallback: true,
        rates: {
          ...PRICED_RATE.rates,
          inputPerMillionMicroUsd: 0,
          outputPerMillionMicroUsd: 0,
        },
      });
      await expect(manager.reserve(makeInput())).rejects.toMatchObject({
        code: BillingErrorCode.PAYG_MODEL_UNPRICED,
      });
      expect(wallets['applyHold']).not.toHaveBeenCalled();
    });
  });

  describe('the affordability clamp', () => {
    // $0.05 balance, $0.001 prompt, $10/M output → 4,900 affordable output
    // tokens against the 30,512 that was asked for.
    it('shortens the answer to fit the balance and says so', async () => {
      const outcome = await manager.reserve(makeInput());
      expect(outcome).toEqual({
        metered: true,
        reservationId: expect.any(String),
        maxOutputTokens: 4_900,
        clamped: true,
        heldMicroUsd: 50_000,
        availableAfterMicroUsd: 0,
      });
    });

    // D6: the provider is physically incapable of producing a response that
    // costs more than the balance, because the ceiling it is called with was
    // derived from that balance.
    it('holds no more than the balance it was computed from', async () => {
      await manager.reserve(makeInput());
      const holdCall = wallets['applyHold'].mock.calls[0];
      expect(holdCall).toBeDefined();
      const held = holdCall?.[0].split;
      expect(held.grantMicroUsd + held.purchasedMicroUsd).toBe(50_000n);
      expect(held.grantMicroUsd).toBe(50_000n);
      expect(held.purchasedMicroUsd).toBe(0n);
    });

    it('does not mark an unclamped request as clamped', async () => {
      const outcome = await manager.reserve(makeInput({ requestedMaxOutputTokens: 1000 }));
      expect(outcome).toMatchObject({ metered: true, maxOutputTokens: 1000, clamped: false });
    });

    it('refuses an empty wallet with PAYG_CREDIT_EXHAUSTED', async () => {
      grants['ensureCurrentPeriod'].mockResolvedValue({
        wallet: makeWallet({ grantMicroUsd: 0n }),
        availableMicroUsd: 0n,
      });
      await expect(manager.reserve(makeInput({ promptTokens: 0 }))).rejects.toMatchObject({
        code: BillingErrorCode.PAYG_CREDIT_EXHAUSTED,
      });
    });

    it('refuses when the prompt alone costs more than the balance', async () => {
      grants['ensureCurrentPeriod'].mockResolvedValue({
        wallet: makeWallet({ grantMicroUsd: 100n }),
        availableMicroUsd: 100n,
      });
      await expect(manager.reserve(makeInput({ promptTokens: 5000 }))).rejects.toMatchObject({
        code: BillingErrorCode.PAYG_PROMPT_TOO_EXPENSIVE,
      });
    });
  });

  describe('the atomic step', () => {
    it('refuses when the Lua script says a credit window is out of room', async () => {
      client.eval.mockResolvedValue([0, 'CREDIT_GRANT', '50000', '50000']);
      await expect(manager.reserve(makeInput())).rejects.toMatchObject({
        code: BillingErrorCode.PAYG_CREDIT_EXHAUSTED,
      });
      expect(usage['createReservation']).not.toHaveBeenCalled();
    });

    it('splits again when holds taken in between emptied the grant, so bought credit pays', async () => {
      grants['ensureCurrentPeriod'].mockResolvedValue({
        wallet: makeWallet({ grantMicroUsd: 50_000n, purchasedMicroUsd: 1_000_000n }),
        availableMicroUsd: 1_050_000n,
      });
      // The first read sees a free grant; by the atomic step others hold all of it.
      client.mget.mockResolvedValueOnce([null, null]).mockResolvedValue(['50000', null]);
      client.eval.mockResolvedValueOnce([0, 'CREDIT_GRANT', '50000', '50000']);

      await expect(manager.reserve(makeInput())).resolves.toMatchObject({ metered: true });
      expect(client.eval).toHaveBeenCalledTimes(2);
    });

    it('splits again when the hold that filled the grant was given back before the second read', async () => {
      client.mget.mockResolvedValue([null, null]);
      client.eval.mockResolvedValueOnce([0, 'CREDIT_GRANT', '50000', '50000']);

      await expect(manager.reserve(makeInput())).resolves.toMatchObject({ metered: true });
      expect(client.eval).toHaveBeenCalledTimes(2);
    });

    it('stops after a fixed number of tries and holds nothing', async () => {
      client.mget.mockResolvedValue([null, null]);
      client.eval.mockResolvedValue([0, 'CREDIT_GRANT', '50000', '50000']);

      await expect(manager.reserve(makeInput())).rejects.toMatchObject({
        code: BillingErrorCode.PAYG_CREDIT_EXHAUSTED,
      });
      expect(client.eval).toHaveBeenCalledTimes(CREDIT_HOLD_SPLIT_TRIES);
      expect(usage['createReservation']).not.toHaveBeenCalled();
    });

    it('fails CLOSED on an unrecognisable Lua reply', async () => {
      client.eval.mockResolvedValue('unexpected');
      await expect(manager.reserve(makeInput())).rejects.toMatchObject({
        code: BillingErrorCode.PAYG_CREDIT_EXHAUSTED,
      });
    });

    it('gives the Redis counters back when the durable write fails', async () => {
      usage['createReservation'].mockRejectedValue(new Error('db down'));
      await expect(manager.reserve(makeInput())).rejects.toThrow('db down');
      // Reserve script + the compensating adjust.
      expect(client.eval).toHaveBeenCalledTimes(2);
      expect(usage['deleteByReservationId']).toHaveBeenCalledTimes(1);
    });
  });

  // The counter lifetimes are admin settings (rule 76). The hold TTL is ARGV 20 and the
  // concurrency TTL ARGV 15 of the reserve script; both are located from the key count.
  describe('counter lifetimes come from the settings registry', () => {
    const reserveArgv = (): string[] => {
      const call = client.eval.mock.calls.find((c: unknown[]) => c[0] === RESERVE_QUOTA_LUA);
      const numKeys = Number((call as unknown[])[1]);
      return (call as unknown[]).slice(2 + numKeys) as string[];
    };
    const HOLD_ARGV_INDEX = 19;
    const SLOT_ARGV_INDEX = 14;

    it('sends the stored hold and slot lifetimes to the script', async () => {
      const { creditHoldTtlSeconds, concurrencySlotTtlSeconds } = authSettingsRegistry.settings;
      tunables = await createLoadedSettingsReader(async () => [
        storedRow(creditHoldTtlSeconds.key, '2400'),
        storedRow(concurrencySlotTtlSeconds.key, '5400'),
      ]);
      manager = build();
      await manager.reserve(makeInput());
      expect(reserveArgv()).toHaveLength(22);
      expect(reserveArgv()[HOLD_ARGV_INDEX]).toBe('2400');
      expect(reserveArgv()[SLOT_ARGV_INDEX]).toBe('5400');
    });

    it('falls to 1800 and 3600 and still reserves when the reader never loaded', async () => {
      tunables = createSettingsReader(async () => {
        throw new Error('table unreachable');
      });
      manager = build();
      await expect(manager.reserve(makeInput())).resolves.toMatchObject({ metered: true });
      expect(reserveArgv()[HOLD_ARGV_INDEX]).toBe('1800');
      expect(reserveArgv()[SLOT_ARGV_INDEX]).toBe('3600');
    });
  });

  // REQ-PLAN-CREDIT-003: a paid month may start in one calendar month and end in the next.
  describe('a hold inside a paid month', () => {
    const START = new Date('2026-08-30T09:00:00.000Z');
    const TEN_DAYS = 10 * 86_400;

    const reserveWith = async (paidPeriodStartAt: Date | null): Promise<string[]> => {
      const wallet = makeWallet({
        paidPeriodStartAt,
        grantResetsAt: new Date(Date.now() + 40 * 86_400_000),
      });
      grants.ensureCurrentPeriod.mockResolvedValue({ wallet, availableMicroUsd: 50_000n });
      wallets['applyHold'].mockResolvedValue(wallet);
      await manager.reserve(makeInput());
      const call = client.eval.mock.calls.find((c: unknown[]) => c[0] === RESERVE_QUOTA_LUA);
      return (call as unknown[]).slice(2) as string[];
    };
    const storedPeriod = (): unknown => usage['createReservation'].mock.calls[0]?.[0];

    it('counts the plan credit hold against the paid month until that month ends', async () => {
      const sent = await reserveWith(START);
      expect(sent.some((value) => value.includes(START.toISOString()))).toBe(true);
      expect(Number(sent.at(-1))).toBeGreaterThan(TEN_DAYS * 3);
      expect(storedPeriod()).toMatchObject({ input: { billingPeriodKey: START.toISOString() } });
    });

    it('keeps the calendar month for a user with no paid month', async () => {
      const sent = await reserveWith(null);
      expect(sent.some((value) => value.includes(START.toISOString()))).toBe(false);
      expect(storedPeriod()).toMatchObject({ input: { billingPeriodKey: null } });
    });
  });

  describe('idempotency', () => {
    it('reuses an open hold for a repeated (userId, requestId)', async () => {
      usage['findOpenPaygReservation'].mockResolvedValue(makeRecord());
      const outcome = await manager.reserve(makeInput());
      expect(outcome).toMatchObject({
        metered: true,
        reservationId: 'res-1',
        heldMicroUsd: 50_000,
      });
      // No second hold against the same wallet.
      expect(client.eval).not.toHaveBeenCalled();
      expect(usage['createReservation']).not.toHaveBeenCalled();
      expect(wallets['applyHold']).not.toHaveBeenCalled();
    });
  });

  describe('a charge-once request id (stored work redone after a lost result)', () => {
    it('takes no second hold once that id has been charged', async () => {
      usage['hasChargedPaygRequest'].mockResolvedValue(true);
      const input = makeInput({ oncePerRequestId: true });
      const outcome = await manager.reserve(input);
      expect(outcome).toEqual({
        metered: false,
        reason: 'ALREADY_CHARGED',
        maxOutputTokens: input.requestedMaxOutputTokens,
      });
      expect(usage['hasChargedPaygRequest']).toHaveBeenCalledWith('user-1', input.requestId);
      expect(client.eval).not.toHaveBeenCalled();
      expect(wallets['applyHold']).not.toHaveBeenCalled();
    });

    it('charges normally when nothing was charged for the id yet', async () => {
      const outcome = await manager.reserve(makeInput({ oncePerRequestId: true }));
      expect(outcome.metered).toBe(true);
      expect(wallets['applyHold']).toHaveBeenCalledTimes(1);
    });

    it('never reads charge history for a caller that does not ask for it', async () => {
      usage['hasChargedPaygRequest'].mockResolvedValue(true);
      const outcome = await manager.reserve(makeInput());
      expect(outcome.metered).toBe(true);
      expect(usage['hasChargedPaygRequest']).not.toHaveBeenCalled();
    });
  });

  describe('a Threads call is bounded by its job budget', () => {
    // $0.05 balance. With $10/M output and a $0.001 prompt the whole balance buys 4,900 tokens.
    it('sizes the hold to what is left of the cap, not to the wallet', async () => {
      threadBudgets.spendCeilingMicroUsd.mockResolvedValue(20_000);
      const outcome = await manager.reserve(makeInput({ threadJobBudgetId: 'budget-1' }));
      expect(threadBudgets.spendCeilingMicroUsd).toHaveBeenCalledWith('budget-1');
      expect(outcome).toMatchObject({ metered: true, clamped: true, heldMicroUsd: 20_000 });
      const held = wallets['applyHold'].mock.calls[0]?.[0].split;
      expect(held.grantMicroUsd + held.purchasedMicroUsd).toBe(20_000n);
    });

    it('never holds more than the wallet even when the cap is larger', async () => {
      threadBudgets.spendCeilingMicroUsd.mockResolvedValue(9_000_000);
      const outcome = await manager.reserve(makeInput({ threadJobBudgetId: 'budget-1' }));
      expect(outcome).toMatchObject({ heldMicroUsd: 50_000 });
    });

    it('says the CAP is too low (not that credit ran out) when the wallet could pay but the cap left cannot carry the call', async () => {
      threadBudgets.spendCeilingMicroUsd.mockResolvedValue(100);
      const failure = await manager
        .reserve(makeInput({ threadJobBudgetId: 'budget-1', promptTokens: 5000 }))
        .catch((error: unknown) => error);
      expect(failure).toMatchObject({ code: BillingErrorCode.PAYG_CAP_TOO_LOW, status: 402 });
      expect(JSON.stringify((failure as { getResponse(): unknown }).getResponse())).toContain(
        '"availableMicroUsd":100',
      );
    });

    it('still says the prompt is too dear when the cap is larger than the wallet', async () => {
      threadBudgets.spendCeilingMicroUsd.mockResolvedValue(9_000_000);
      await expect(
        manager.reserve(makeInput({ threadJobBudgetId: 'budget-1', promptTokens: 9_000_000 })),
      ).rejects.toMatchObject({ code: BillingErrorCode.PAYG_PROMPT_TOO_EXPENSIVE });
    });

    it('refuses with PAYG_CREDIT_EXHAUSTED when the cap is spent or the budget is closed', async () => {
      threadBudgets.spendCeilingMicroUsd.mockResolvedValue(0);
      await expect(
        manager.reserve(makeInput({ threadJobBudgetId: 'budget-1', promptTokens: 0 })),
      ).rejects.toMatchObject({ code: BillingErrorCode.PAYG_CREDIT_EXHAUSTED });
    });

    // D06-b: routing prices a model nobody priced at the provider's DEAREST rate. For a chat that
    // bounds spend; for a job of dozens of calls it held ~the whole cap and billed a made-up price.
    describe('a model with no published price', () => {
      const fallbackRate = { ...PRICED_RATE, isFallbackRate: true };

      it('is refused up front with PAYG_MODEL_UNPRICED, before any hold or allowance slot', async () => {
        rates['findRate'].mockResolvedValue(fallbackRate);

        await expect(
          manager.reserve(makeInput({ threadJobBudgetId: 'budget-1' })),
        ).rejects.toMatchObject({ code: BillingErrorCode.PAYG_MODEL_UNPRICED, status: 402 });

        expect(wallets['applyHold']).not.toHaveBeenCalled();
        expect(client.eval).not.toHaveBeenCalled();
        expect(usage['createReservation']).not.toHaveBeenCalled();
        expect(freeAllowance.tryAdmit).not.toHaveBeenCalled();
      });

      it('is not reported as the cap being too low', async () => {
        rates['findRate'].mockResolvedValue(fallbackRate);
        threadBudgets.spendCeilingMicroUsd.mockResolvedValue(100);

        await expect(
          manager.reserve(makeInput({ threadJobBudgetId: 'budget-1' })),
        ).rejects.not.toMatchObject({ code: BillingErrorCode.PAYG_CAP_TOO_LOW });
      });

      it('is still held at the fallback rate for an ordinary chat call (bounded, usable)', async () => {
        rates['findRate'].mockResolvedValue(fallbackRate);

        const outcome = await manager.reserve(makeInput());

        expect(outcome).toMatchObject({ metered: true, heldMicroUsd: 50_000 });
      });

      it('a priced model is unaffected inside a Threads job', async () => {
        const outcome = await manager.reserve(makeInput({ threadJobBudgetId: 'budget-1' }));

        expect(outcome).toMatchObject({ metered: true });
      });
    });

    it('is unchanged for a call with no budget', async () => {
      const outcome = await manager.reserve(makeInput());
      expect(outcome).toMatchObject({ heldMicroUsd: 50_000 });
    });

    it('settles the budget call at what the user was CHARGED, not at the hold', async () => {
      wallets['applySettlement'].mockResolvedValue({
        chargedMicroUsd: 4_829n,
        refundedMicroUsd: 16_171n,
        availableAfterMicroUsd: 0n,
        periodGrantMicroUsd: 0n,
      });
      await manager.finalize({
        reservationId: 'res-1',
        promptTokens: 1000,
        completionTokens: 2000,
        cachedPromptTokens: 0,
        reasoningTokens: 0,
        toolCalls: 0,
        searchCalls: 0,
      });
      expect(threadBudgets.settleForReservation).toHaveBeenCalledWith('res-1', 4_829n);
    });

    it('does not settle the budget for a replayed finalize', async () => {
      usage['markFinalized'].mockResolvedValue(0);
      await manager.finalize({
        reservationId: 'res-1',
        promptTokens: 1,
        completionTokens: 1,
        cachedPromptTokens: 0,
        reasoningTokens: 0,
        toolCalls: 0,
        searchCalls: 0,
      });
      expect(threadBudgets.settleForReservation).not.toHaveBeenCalled();
    });
  });

  describe('finalize', () => {
    it('prices the usage and moves the ledger', async () => {
      await manager.finalize({
        reservationId: 'res-1',
        promptTokens: 1000,
        completionTokens: 2000,
        cachedPromptTokens: 0,
        reasoningTokens: 0,
        toolCalls: 0,
        searchCalls: 0,
      });
      // 1,000 input @ $1/M + 2,000 output @ $10/M = 1,000 + 20,000 micro-USD.
      expect(wallets['applySettlement']).toHaveBeenCalledWith(
        expect.objectContaining({
          actualMicroUsd: 21_000n,
          reservationId: 'res-1',
          // Carried forward from the RESERVATION row so the settled line can
          // still say where the money went.
          surface: PaygSurface.CHAT,
        }),
      );
      expect(usage['markFinalized']).toHaveBeenCalledTimes(1);
    });

    it('is a no-op for a reservation another replica already settled', async () => {
      usage['markFinalized'].mockResolvedValue(0);
      await manager.finalize({
        reservationId: 'res-1',
        promptTokens: 1000,
        completionTokens: 2000,
        cachedPromptTokens: 0,
        reasoningTokens: 0,
        toolCalls: 0,
        searchCalls: 0,
      });
      expect(await movedCount(wallets['applySettlement'])).toBe(0);
    });

    it('crash while settling: the hold is not marked FINALIZED on its own, so a retry still settles it once', async () => {
      wallets['applySettlement'].mockRejectedValueOnce(new Error('database went away'));
      const input = {
        reservationId: 'res-1',
        promptTokens: 1000,
        completionTokens: 2000,
        cachedPromptTokens: 0,
        reasoningTokens: 0,
        toolCalls: 0,
        searchCalls: 0,
      };
      await expect(manager.finalize(input)).rejects.toThrow('database went away');
      // The state change travels INSIDE the wallet transaction: the failed call never wrote it.
      expect(usage['markFinalized']).not.toHaveBeenCalled();
      const retry = await manager.finalize(input);
      expect(retry.settled).toBe(true);
      expect(usage['markFinalized']).toHaveBeenCalledTimes(1);
      expect(await movedCount(wallets['applySettlement'])).toBe(1);
    });

    it('hands the state change to the wallet transaction as a gate, with the finalize figures', async () => {
      await manager.finalize({
        reservationId: 'res-1',
        promptTokens: 1000,
        completionTokens: 2000,
        cachedPromptTokens: 0,
        reasoningTokens: 0,
        toolCalls: 0,
        searchCalls: 0,
      });
      const call = wallets['applySettlement'].mock.calls[0]?.[0] as { gate?: unknown };
      expect(typeof call.gate).toBe('function');
    });

    it('ignores an unknown reservation instead of failing the request', async () => {
      usage['findByReservationId'].mockResolvedValue(null);
      await expect(
        manager.finalize({
          reservationId: 'missing',
          promptTokens: 1,
          completionTokens: 1,
          cachedPromptTokens: 0,
          reasoningTokens: 0,
          toolCalls: 0,
          searchCalls: 0,
        }),
      ).resolves.toEqual({ settled: false, billingMode: PaygBillingMode.UNKNOWN });
      // No reservation, no user: the billing mode is never even looked up.
      expect(billingModes['resolve']).not.toHaveBeenCalled();
    });
  });

  // F108: the settled cost rides back on finalize for a PAYG user ONLY. The
  // number is internal margin for everyone else, so each non-PAYG branch is
  // asserted to carry no cost key at all - not undefined, not zero, absent.
  describe('finalize outcome (F108)', () => {
    const FINALIZE_INPUT = {
      reservationId: 'res-1',
      promptTokens: 1000,
      completionTokens: 2000,
      cachedPromptTokens: 0,
      reasoningTokens: 0,
      toolCalls: 0,
      searchCalls: 0,
    };

    it('returns the charged amount in integer micro-USD for a PAYG user', async () => {
      const outcome = await manager.finalize(FINALIZE_INPUT);
      expect(outcome).toEqual({
        settled: true,
        billingMode: PaygBillingMode.PAYG,
        settledCostMicroUsd: 21_000,
      });
      expect(Number.isInteger(outcome.settledCostMicroUsd)).toBe(true);
      // Resolved for the reservation's owner, after the money moved.
      expect(billingModes['resolve']).toHaveBeenCalledWith('user-1');
    });

    it('discloses the CHARGE, not the priced cost, when the provider overran the hold', async () => {
      wallets['applySettlement'].mockResolvedValue({
        chargedMicroUsd: 50_000n,
        refundedMicroUsd: 0n,
        availableAfterMicroUsd: 0n,
        periodGrantMicroUsd: 300_000n,
      });
      const outcome = await manager.finalize({ ...FINALIZE_INPUT, completionTokens: 500_000 });
      expect(outcome.settledCostMicroUsd).toBe(50_000);
    });

    it('keeps a zero charge as zero for a PAYG user', async () => {
      wallets['applySettlement'].mockResolvedValue({
        chargedMicroUsd: 0n,
        refundedMicroUsd: 50_000n,
        availableAfterMicroUsd: 50_000n,
        periodGrantMicroUsd: 300_000n,
      });
      const outcome = await manager.finalize({
        ...FINALIZE_INPUT,
        promptTokens: 0,
        completionTokens: 0,
      });
      expect(outcome).toEqual({
        settled: true,
        billingMode: PaygBillingMode.PAYG,
        settledCostMicroUsd: 0,
      });
    });

    it.each([PaygBillingMode.SUBSCRIPTION, PaygBillingMode.UNKNOWN])(
      'omits the cost entirely for %s',
      async (mode) => {
        billingModes['resolve'].mockResolvedValue(mode);
        const outcome = await manager.finalize(FINALIZE_INPUT);
        expect(outcome).toEqual({ settled: true, billingMode: mode });
        expect(outcome).not.toHaveProperty('settledCostMicroUsd');
        // The money still moved: only the DISCLOSURE is withheld.
        expect(wallets['applySettlement']).toHaveBeenCalledTimes(1);
      },
    );

    it('never carries a provider rate, a margin or a priced cost beside the charge', async () => {
      const outcome = await manager.finalize(FINALIZE_INPUT);
      expect(Object.keys(outcome).sort()).toEqual([
        'billingMode',
        'settled',
        'settledCostMicroUsd',
      ]);
      expect(JSON.stringify(outcome)).not.toMatch(/rate|margin|provider|actual|ceiling/i);
    });

    it('withholds a charge that is not a safe integer instead of rounding it', async () => {
      wallets['applySettlement'].mockResolvedValue({
        chargedMicroUsd: BigInt(Number.MAX_SAFE_INTEGER) + 1n,
        refundedMicroUsd: 0n,
        availableAfterMicroUsd: 0n,
        periodGrantMicroUsd: 300_000n,
      });
      const outcome = await manager.finalize(FINALIZE_INPUT);
      expect(outcome.billingMode).toBe(PaygBillingMode.PAYG);
      expect(outcome).not.toHaveProperty('settledCostMicroUsd');
    });

    it('reports a replay as not settled, with no cost and no billing-mode lookup', async () => {
      usage['markFinalized'].mockResolvedValue(0);
      const outcome = await manager.finalize(FINALIZE_INPUT);
      expect(outcome).toEqual({ settled: false, billingMode: PaygBillingMode.UNKNOWN });
      expect(billingModes['resolve']).not.toHaveBeenCalled();
    });
  });

  describe('release', () => {
    it('gives the hold back', async () => {
      await manager.release('res-1', 'PROVIDER_ERROR');
      expect(wallets['applyRelease']).toHaveBeenCalledWith(
        expect.objectContaining({
          reservationId: 'res-1',
          held: { grantMicroUsd: 50_000n, purchasedMicroUsd: 0n },
        }),
      );
    });

    it('is a no-op on a DOUBLE release, not a double refund', async () => {
      usage['markReleased'].mockResolvedValueOnce(1).mockResolvedValueOnce(0);
      await manager.release('res-1', 'PROVIDER_ERROR');
      await manager.release('res-1', 'PROVIDER_ERROR');
      expect(await movedCount(wallets['applyRelease'])).toBe(1);
    });

    it('crash while releasing: the hold is not marked RELEASED without its ledger row, so a retry releases it once', async () => {
      wallets['applyRelease'].mockRejectedValueOnce(new Error('database went away'));
      await expect(manager.release('res-1', 'TIMEOUT')).rejects.toThrow('database went away');
      expect(usage['markReleased']).not.toHaveBeenCalled();
      await manager.release('res-1', 'TIMEOUT');
      expect(usage['markReleased']).toHaveBeenCalledTimes(1);
      expect(await movedCount(wallets['applyRelease'])).toBe(1);
    });

    it('a release that finds the hold already settled counts no counters and gives nothing back', async () => {
      usage['markReleased'].mockResolvedValue(0);
      await manager.release('res-1', 'TIMEOUT');
      expect(await movedCount(wallets['applyRelease'])).toBe(0);
      expect(redis['getClient']).not.toHaveBeenCalled();
    });

    it('ignores a reservation that was never PAYG', async () => {
      usage['findByReservationId'].mockResolvedValue(makeRecord({ isPayg: false }));
      await manager.release('res-1', 'CANCELLED');
      expect(wallets['applyRelease']).not.toHaveBeenCalled();
    });
  });
  // ADR-142: the plan's free requests on a credit connector. Credit is spent
  // FIRST; the allowance is only the fallback when credit cannot cover the call.
  describe('the free allowance fallback', () => {
    const UNLIMITED = { limit: null, requestCeilingMicroUsd: 150_000n };
    const EMPTY_WALLET = { wallet: makeWallet({ grantMicroUsd: 0n }), availableMicroUsd: 0n };
    const ADMISSION = {
      counter: { userId: 'user-1', provider: 'OPENAI', periodKey: '2026-08' },
      countsSlot: true,
      maxOutputTokens: 14_900,
      clamped: true,
      worstCaseCostMicroUsd: 150_000n,
    };

    beforeEach(() => {
      grants['ensureCurrentPeriod'].mockResolvedValue(EMPTY_WALLET);
      // An UNLIMITED allowance (null) stays credit-first: only a capped one is
      // counted ahead of the wallet (see the capped describe below).
      freeAllowance.resolvePolicy.mockResolvedValue(UNLIMITED);
      freeAllowance.tryAdmit.mockResolvedValue({ status: 'ADMITTED', admission: ADMISSION });
    });

    it('admits an empty wallet on the allowance: no hold, a zero-amount ledger trace', async () => {
      const outcome = await manager.reserve(makeInput());

      expect(outcome).toEqual({
        metered: true,
        reservationId: expect.any(String),
        maxOutputTokens: 14_900,
        clamped: true,
        heldMicroUsd: 0,
        availableAfterMicroUsd: 0,
        freeAllowance: true,
      });
      expect(wallets['applyHold']).not.toHaveBeenCalled();
      expect(client.eval).not.toHaveBeenCalled();
      expect(wallets['recordFreeAllowance']).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: 'user-1',
          provider: 'OPENAI',
          model: 'gpt-5',
          surface: PaygSurface.CHAT,
          reason: 'FREE_ALLOWANCE_USED',
        }),
      );
    });

    it('records a count-waived Thread admission as UNCOUNTED so its release returns no slot', async () => {
      freeAllowance.tryAdmit.mockResolvedValue({
        status: 'ADMITTED',
        admission: { ...ADMISSION, countsSlot: false },
      });

      await manager.reserve(makeInput({ surface: PaygSurface.THREADS }));

      expect(wallets['recordFreeAllowance']).toHaveBeenCalledWith(
        expect.objectContaining({ reason: 'FREE_ALLOWANCE_USED:UNCOUNTED' }),
      );
    });

    it('writes the usage row flagged as an allowance call, holding nothing', async () => {
      await manager.reserve(makeInput());

      const [{ input }] = usage['createReservation'].mock.calls[0] as [
        {
          input: {
            isFreeAllowance: boolean;
            isPayg: boolean;
            creditGrantMicroUsd: bigint;
            creditPurchasedMicroUsd: bigint;
            estimatedCostMicroUsd: bigint;
          };
        },
      ];
      expect(input.isFreeAllowance).toBe(true);
      expect(input.isPayg).toBe(true);
      expect(input.creditGrantMicroUsd).toBe(0n);
      expect(input.creditPurchasedMicroUsd).toBe(0n);
      // The absorbed worst case, so plan cost aggregates still see the spend.
      expect(input.estimatedCostMicroUsd).toBe(150_000n);
    });

    it('CREDIT FIRST: a user whose wallet can pay is charged and never touches the allowance', async () => {
      grants['ensureCurrentPeriod'].mockResolvedValue({
        wallet: makeWallet(),
        availableMicroUsd: 50_000n,
      });

      const outcome = await manager.reserve(makeInput());

      expect(outcome).toMatchObject({ metered: true, heldMicroUsd: 50_000 });
      expect(outcome).not.toHaveProperty('freeAllowance');
      expect(freeAllowance.tryAdmit).not.toHaveBeenCalled();
      expect(wallets['applyHold']).toHaveBeenCalledTimes(1);
    });

    it('falls back when credit cannot cover the prompt (too little, not zero)', async () => {
      grants['ensureCurrentPeriod'].mockResolvedValue({
        wallet: makeWallet({ grantMicroUsd: 100n }),
        availableMicroUsd: 100n,
      });

      await expect(manager.reserve(makeInput({ promptTokens: 5000 }))).resolves.toMatchObject({
        freeAllowance: true,
      });
      expect(wallets['applyHold']).not.toHaveBeenCalled();
    });

    it('falls back when a concurrent request took the credit (the atomic step refused)', async () => {
      grants['ensureCurrentPeriod'].mockResolvedValue({
        wallet: makeWallet(),
        availableMicroUsd: 50_000n,
      });
      client.eval.mockResolvedValue([0, 'CREDIT_GRANT', '50000', '50000']);

      await expect(manager.reserve(makeInput())).resolves.toMatchObject({ freeAllowance: true });
    });

    it('an unlimited allowance that cannot admit reads like an empty wallet: 402 PAYG_CREDIT_EXHAUSTED', async () => {
      freeAllowance.tryAdmit.mockResolvedValue({ status: 'PROMPT_TOO_LARGE' });

      await expect(manager.reserve(makeInput())).rejects.toMatchObject({
        code: BillingErrorCode.PAYG_CREDIT_EXHAUSTED,
      });
      expect(usage['createReservation']).not.toHaveBeenCalled();
      expect(wallets['recordFreeAllowance']).not.toHaveBeenCalled();
    });

    it('keeps PAYG_PROMPT_TOO_EXPENSIVE when the user HAS credit the prompt outgrew', async () => {
      grants['ensureCurrentPeriod'].mockResolvedValue({
        wallet: makeWallet({ grantMicroUsd: 100n }),
        availableMicroUsd: 100n,
      });
      freeAllowance.tryAdmit.mockResolvedValue({ status: 'PROMPT_TOO_LARGE' });

      await expect(manager.reserve(makeInput({ promptTokens: 5000 }))).rejects.toMatchObject({
        code: BillingErrorCode.PAYG_PROMPT_TOO_EXPENSIVE,
      });
    });

    it('does not mask a real failure: a database error is not a credit refusal', async () => {
      grants['ensureCurrentPeriod'].mockResolvedValue({
        wallet: makeWallet(),
        availableMicroUsd: 50_000n,
      });
      usage['createReservation'].mockRejectedValue(new Error('db down'));

      await expect(manager.reserve(makeInput())).rejects.toThrow('db down');
      expect(freeAllowance.tryAdmit).not.toHaveBeenCalled();
    });

    it('gives the counter slot back when the durable write fails', async () => {
      usage['createReservation'].mockRejectedValue(new Error('db down'));

      await expect(manager.reserve(makeInput())).rejects.toThrow('db down');

      expect(freeAllowance.giveBack).toHaveBeenCalledWith(ADMISSION.counter, 150_000n, true);
      expect(usage['deleteByReservationId']).toHaveBeenCalledTimes(1);
    });

    it('gives the counter slot back when the ledger trace cannot be written', async () => {
      wallets['recordFreeAllowance'].mockRejectedValue(new Error('ledger down'));

      await expect(manager.reserve(makeInput())).rejects.toThrow('ledger down');

      expect(freeAllowance.giveBack).toHaveBeenCalledWith(ADMISSION.counter, 150_000n, true);
    });

    it('a retried request reuses its allowance hold instead of taking a second slot', async () => {
      usage['findOpenPaygReservation'].mockResolvedValue(
        makeRecord({
          isFreeAllowance: true,
          creditGrantMicroUsd: 0n,
          creditPurchasedMicroUsd: 0n,
        }),
      );

      const outcome = await manager.reserve(makeInput({ requestedMaxOutputTokens: 800 }));

      expect(outcome).toEqual({
        metered: true,
        reservationId: 'res-1',
        maxOutputTokens: 800,
        clamped: false,
        heldMicroUsd: 0,
        availableAfterMicroUsd: 0,
        freeAllowance: true,
      });
      expect(freeAllowance.tryAdmit).not.toHaveBeenCalled();
    });

    it('does not consult the allowance for an unmetered request', async () => {
      policy['getPolicy'].mockResolvedValue({ OPENAI: false });

      await manager.reserve(makeInput());

      expect(freeAllowance.tryAdmit).not.toHaveBeenCalled();
    });

    describe('finalize', () => {
      const allowanceRecord = (): ReturnType<typeof makeRecord> =>
        makeRecord({
          isFreeAllowance: true,
          creditGrantMicroUsd: 0n,
          creditPurchasedMicroUsd: 0n,
          estimatedCostMicroUsd: 150_000n,
        });
      const usageReport = {
        reservationId: 'res-1',
        promptTokens: 1000,
        completionTokens: 500,
        cachedPromptTokens: 0,
        reasoningTokens: 0,
        toolCalls: 0,
        searchCalls: 0,
      };

      // F108: what the PLATFORM paid for an absorbed call is never shown to the
      // user, even a PAYG one, and it never reaches the billing-mode lookup.
      it('discloses no cost for an absorbed call (F108)', async () => {
        usage['findByReservationId'].mockResolvedValue(allowanceRecord());

        const outcome = await manager.finalize(usageReport);

        expect(outcome).toEqual({ settled: true, billingMode: PaygBillingMode.UNKNOWN });
        expect(outcome).not.toHaveProperty('settledCostMicroUsd');
        expect(billingModes['resolve']).not.toHaveBeenCalled();
      });

      it('moves no money: no settlement, no counter change', async () => {
        usage['findByReservationId'].mockResolvedValue(allowanceRecord());

        await manager.finalize(usageReport);

        expect(usage['markFinalized']).toHaveBeenCalledTimes(1);
        expect(wallets['applySettlement']).not.toHaveBeenCalled();
        expect(freeAllowance.giveBack).not.toHaveBeenCalled();
        expect(events['publishBalanceState']).not.toHaveBeenCalled();
      });

      it('records what the platform actually paid on the row', async () => {
        usage['findByReservationId'].mockResolvedValue(allowanceRecord());

        await manager.finalize(usageReport);

        // 1000 in at $1/M plus 500 out at $10/M.
        expect(usage['markFinalized']).toHaveBeenCalledWith(
          expect.objectContaining({ actualCostMicroUsd: 6_000n }),
        );
      });

      it('settles the meter to what the call really cost, freeing the rest of its hold', async () => {
        usage['findByReservationId'].mockResolvedValue(allowanceRecord());

        await manager.finalize(usageReport);

        // Held $0.15 at admission; the call cost $0.006.
        expect(freeAllowance.settleSpend).toHaveBeenCalledWith(
          expect.objectContaining({ userId: 'user-1' }),
          150_000n,
          6_000n,
        );
      });

      // N-3: a call that failed before the provider billed anything reports no tokens; the
      // meter must give back the whole worst case it held, not keep it.
      it('frees the WHOLE held cost when the call used no tokens', async () => {
        usage['findByReservationId'].mockResolvedValue(allowanceRecord());

        await manager.finalize({ ...usageReport, promptTokens: 0, completionTokens: 0 });

        expect(freeAllowance.settleSpend).toHaveBeenCalledWith(
          expect.objectContaining({ userId: 'user-1' }),
          150_000n,
          0n,
        );
      });

      it('records the admission estimate, never zero, when the price lookup fails', async () => {
        usage['findByReservationId'].mockResolvedValue(allowanceRecord());
        rates['findRate'].mockResolvedValue(null);

        await manager.finalize(usageReport);

        expect(usage['markFinalized']).toHaveBeenCalledWith(
          expect.objectContaining({ actualCostMicroUsd: 150_000n }),
        );
      });
    });

    describe('release', () => {
      const allowanceRecord = (): ReturnType<typeof makeRecord> =>
        makeRecord({
          isFreeAllowance: true,
          creditGrantMicroUsd: 0n,
          creditPurchasedMicroUsd: 0n,
          monthKey: '2026-08',
        });

      it('gives the slot back on the month it was taken in and writes a compensating row', async () => {
        usage['findByReservationId'].mockResolvedValue(allowanceRecord());

        await manager.release('res-1', 'PROVIDER_ERROR');

        expect(freeAllowance.giveBack).toHaveBeenCalledWith(
          {
            userId: 'user-1',
            provider: 'OPENAI',
            periodKey: '2026-08',
          },
          expect.any(BigInt),
          true,
        );
        expect(wallets['recordFreeAllowance']).toHaveBeenCalledWith(
          expect.objectContaining({ reason: 'FREE_ALLOWANCE_RETURNED:PROVIDER_ERROR' }),
        );
        expect(wallets['applyRelease']).not.toHaveBeenCalled();
      });

      // N-3: a failed, cancelled or refused call returns the money it held, not only the slot.
      it.each(['PROVIDER_ERROR', 'CANCELLED', 'TIMEOUT'])(
        'returns the full held cost to the meter on %s',
        async (reason) => {
          usage['findByReservationId'].mockResolvedValue({
            ...allowanceRecord(),
            estimatedCostMicroUsd: 23_807n,
          });

          await manager.release('res-1', reason);

          expect(freeAllowance.giveBack).toHaveBeenCalledWith(
            { userId: 'user-1', provider: 'OPENAI', periodKey: '2026-08' },
            23_807n,
            true,
          );
        },
      );

      it('gives NO slot back for a Thread call that took none (D-L2-04)', async () => {
        usage['findByReservationId'].mockResolvedValue(allowanceRecord());
        ledger.findFreeAllowanceCountsSlot.mockResolvedValue(false);

        await manager.release('res-1', 'PROVIDER_ERROR');

        expect(ledger.findFreeAllowanceCountsSlot).toHaveBeenCalledWith('res-1');
        expect(freeAllowance.giveBack).toHaveBeenCalledWith(
          { userId: 'user-1', provider: 'OPENAI', periodKey: '2026-08' },
          expect.any(BigInt),
          false,
        );
      });

      it('returns the slot ONCE: a double release is a no-op', async () => {
        usage['findByReservationId'].mockResolvedValue(allowanceRecord());
        usage['markReleased'].mockResolvedValueOnce(1).mockResolvedValueOnce(0);

        await manager.release('res-1', 'CANCELLED');
        await manager.release('res-1', 'CANCELLED');

        expect(freeAllowance.giveBack).toHaveBeenCalledTimes(1);
        expect(wallets['recordFreeAllowance']).toHaveBeenCalledTimes(1);
      });

      it('touches no Redis hold counter: nothing was held', async () => {
        usage['findByReservationId'].mockResolvedValue(allowanceRecord());

        await manager.release('res-1', 'TIMEOUT');

        expect(client.eval).not.toHaveBeenCalled();
      });
    });
  });

  // Owner decision 2026-10-02 (ADR-142 update): a plan with a finite allowance
  // counts EVERY credit-connector request ahead of the wallet and refuses N+1 with
  // PAYG_FREE_ALLOWANCE_EXHAUSTED, grant or no grant; purchased credit bypasses
  // the cap; the cap holds with the metering kill switch OFF.
  describe('the capped free allowance (N requests a month, one total)', () => {
    const cappedPolicy = (limit: number) => ({ limit, requestCeilingMicroUsd: 60_000n });
    const ADMISSION = {
      counter: { userId: 'user-1', provider: '*', periodKey: '2026-08' },
      countsSlot: true,
      maxOutputTokens: 14_900,
      clamped: true,
      worstCaseCostMicroUsd: 60_000n,
    };
    const GRANT_WALLET = { wallet: makeWallet(), availableMicroUsd: 50_000n };

    /** An in-memory stand-in for the guarded counter: ADMITTED while below the limit. */
    const useCounter = (limit: number): { used: () => number } => {
      let used = 0;
      freeAllowance.resolvePolicy.mockResolvedValue(cappedPolicy(limit));
      freeAllowance.tryAdmit.mockImplementation(async () => {
        if (used >= limit) {
          return { status: 'SPENT', limit };
        }
        used += 1;
        return { status: 'ADMITTED', admission: ADMISSION };
      });
      return { used: () => used };
    };

    beforeEach(() => {
      freeAllowance.resolvePolicy.mockResolvedValue(cappedPolicy(5));
      freeAllowance.tryAdmit.mockResolvedValue({ status: 'ADMITTED', admission: ADMISSION });
    });

    it('counts a grant-funded user first: the request is a free request, nothing is held', async () => {
      grants['ensureCurrentPeriod'].mockResolvedValue(GRANT_WALLET);

      const outcome = await manager.reserve(makeInput());

      expect(outcome).toMatchObject({ metered: true, freeAllowance: true, heldMicroUsd: 0 });
      expect(freeAllowance.tryAdmit).toHaveBeenCalledTimes(1);
      expect(wallets['applyHold']).not.toHaveBeenCalled();
      expect(client.eval).not.toHaveBeenCalled();
    });

    it('refuses with PAYG_FREE_ALLOWANCE_EXHAUSTED once the cap is spent, even with a grant that could pay', async () => {
      grants['ensureCurrentPeriod'].mockResolvedValue(GRANT_WALLET);
      freeAllowance.tryAdmit.mockResolvedValue({ status: 'SPENT', limit: 5 });

      await expect(manager.reserve(makeInput())).rejects.toMatchObject({
        code: BillingErrorCode.PAYG_FREE_ALLOWANCE_EXHAUSTED,
      });
      expect(wallets['applyHold']).not.toHaveBeenCalled();
      expect(usage['createReservation']).not.toHaveBeenCalled();
    });

    it.each([5, 15])(
      'a plan of %i admits exactly that many requests and refuses the next',
      async (limit) => {
        const counter = useCounter(limit);
        grants['ensureCurrentPeriod'].mockResolvedValue(GRANT_WALLET);

        for (let i = 0; i < limit; i += 1) {
          await expect(
            manager.reserve(makeInput({ requestId: `req-${i}` })),
          ).resolves.toMatchObject({
            freeAllowance: true,
          });
        }
        await expect(manager.reserve(makeInput({ requestId: 'req-over' }))).rejects.toMatchObject({
          code: BillingErrorCode.PAYG_FREE_ALLOWANCE_EXHAUSTED,
        });
        expect(counter.used()).toBe(limit);
      },
    );

    it('is ONE total: requests on different providers draw from the same count', async () => {
      const counter = useCounter(5);
      policy['getPolicy'].mockResolvedValue({ OPENAI: true, ANTHROPIC: true, GROK: true });
      grants['ensureCurrentPeriod'].mockResolvedValue(GRANT_WALLET);
      const providers = ['OPENAI', 'ANTHROPIC', 'GROK'];

      const results = await Promise.allSettled(
        Array.from({ length: 8 }, (_, i) =>
          manager.reserve(
            makeInput({
              requestId: `req-${i}`,
              provider: providers[i % providers.length] ?? 'GROK',
            }),
          ),
        ),
      );

      expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(5);
      expect(counter.used()).toBe(5);
    });

    it('PURCHASED credit bypasses the cap: charged from the wallet, the counter untouched', async () => {
      grants['ensureCurrentPeriod'].mockResolvedValue({
        wallet: makeWallet({ purchasedMicroUsd: 40_000n }),
        availableMicroUsd: 90_000n,
      });
      freeAllowance.tryAdmit.mockResolvedValue({ status: 'SPENT', limit: 5 });

      const outcome = await manager.reserve(makeInput());

      expect(outcome).toMatchObject({ metered: true });
      expect(outcome).not.toHaveProperty('freeAllowance');
      expect(freeAllowance.tryAdmit).not.toHaveBeenCalled();
      expect(wallets['applyHold']).toHaveBeenCalledTimes(1);
    });

    it('a prompt the per-request ceiling cannot pay is PAYG_PROMPT_TOO_EXPENSIVE, not a spent cap', async () => {
      grants['ensureCurrentPeriod'].mockResolvedValue(GRANT_WALLET);
      freeAllowance.tryAdmit.mockResolvedValue({ status: 'PROMPT_TOO_LARGE' });

      await expect(manager.reserve(makeInput())).rejects.toMatchObject({
        code: BillingErrorCode.PAYG_PROMPT_TOO_EXPENSIVE,
      });
    });

    it('refuses a model the free allowance does not cover with its own code, taking no slot', async () => {
      grants['ensureCurrentPeriod'].mockResolvedValue(GRANT_WALLET);
      freeAllowance.tryAdmit.mockResolvedValue({ status: 'MODEL_NOT_COVERED' });

      await expect(manager.reserve(makeInput())).rejects.toMatchObject({
        code: BillingErrorCode.PAYG_MODEL_NOT_IN_FREE_ALLOWANCE,
      });
      expect(freeAllowance.giveBack).not.toHaveBeenCalled();
    });

    it('a per-unit surface is not counted: the wallet decides it as before', async () => {
      grants['ensureCurrentPeriod'].mockResolvedValue(GRANT_WALLET);
      freeAllowance.tryAdmit.mockResolvedValue({ status: 'INELIGIBLE' });

      const outcome = await manager.reserve(
        makeInput({ surface: PaygSurface.IMAGE, imageUnits: 1 }),
      );

      expect(outcome).toMatchObject({ metered: true });
      expect(outcome).not.toHaveProperty('freeAllowance');
    });

    it('a request that fails gives its slot back so it does not count', async () => {
      usage['findByReservationId'].mockResolvedValue(
        makeRecord({
          isFreeAllowance: true,
          creditGrantMicroUsd: 0n,
          creditPurchasedMicroUsd: 0n,
          monthKey: '2026-08',
        }),
      );

      await manager.release('res-1', 'PROVIDER_ERROR');

      expect(freeAllowance.giveBack).toHaveBeenCalledWith(
        {
          userId: 'user-1',
          provider: 'OPENAI',
          periodKey: '2026-08',
        },
        expect.any(BigInt),
        true,
      );
    });

    describe('with the metering kill switch OFF (production never had the row)', () => {
      beforeEach(() => {
        settings['isEnabled'].mockResolvedValue(false);
      });

      it('still counts a capped plan, and prices and holds nothing', async () => {
        const outcome = await manager.reserve(makeInput());

        expect(outcome).toMatchObject({ metered: true, freeAllowance: true, heldMicroUsd: 0 });
        expect(freeAllowance.tryAdmit).toHaveBeenCalledWith(
          expect.objectContaining({ provider: 'OPENAI' }),
          null,
          cappedPolicy(5),
          expect.any(Date),
        );
        expect(rates['findRate']).not.toHaveBeenCalled();
        expect(grants['ensureCurrentPeriod']).not.toHaveBeenCalled();
        expect(wallets['applyHold']).not.toHaveBeenCalled();
      });

      it.each([5, 15])('stops at exactly %i requests', async (limit) => {
        useCounter(limit);

        for (let i = 0; i < limit; i += 1) {
          await manager.reserve(makeInput({ requestId: `req-${i}` }));
        }
        await expect(manager.reserve(makeInput({ requestId: 'req-over' }))).rejects.toMatchObject({
          code: BillingErrorCode.PAYG_FREE_ALLOWANCE_EXHAUSTED,
        });
      });

      it('leaves a paid plan (no allowance policy) unmetered exactly as before', async () => {
        freeAllowance.resolvePolicy.mockResolvedValue(null);

        await expect(manager.reserve(makeInput())).resolves.toEqual({
          metered: false,
          reason: 'METERING_DISABLED',
          maxOutputTokens: DEFAULT_MAX_OUTPUT,
        });
        expect(freeAllowance.tryAdmit).not.toHaveBeenCalled();
      });

      it('leaves an UNLIMITED allowance unmetered: there is no number to stop at', async () => {
        freeAllowance.resolvePolicy.mockResolvedValue({ limit: null, requestCeilingMicroUsd: 1n });

        await expect(manager.reserve(makeInput())).resolves.toMatchObject({ metered: false });
        expect(freeAllowance.tryAdmit).not.toHaveBeenCalled();
      });

      it('never counts a local provider', async () => {
        await expect(manager.reserve(makeInput({ provider: 'OLLAMA' }))).resolves.toMatchObject({
          metered: false,
        });
        expect(freeAllowance.tryAdmit).not.toHaveBeenCalled();
      });

      it('never counts a provider the connector policy does not meter', async () => {
        policy['getPolicy'].mockResolvedValue({ OPENAI: false });

        await expect(manager.reserve(makeInput())).resolves.toMatchObject({ metered: false });
        expect(freeAllowance.tryAdmit).not.toHaveBeenCalled();
      });

      it('never counts an administrator', async () => {
        users['findUserById'].mockResolvedValue({ id: 'admin-1', role: UserRole.ADMIN });

        await expect(manager.reserve(makeInput())).resolves.toMatchObject({ metered: false });
        expect(freeAllowance.tryAdmit).not.toHaveBeenCalled();
      });

      it('counts coding-agent turns and stops them at the cap', async () => {
        useCounter(2);

        for (let i = 0; i < 2; i += 1) {
          await manager.reserve(
            makeInput({ surface: PaygSurface.CODING_AGENT, requestId: `a-${i}` }),
          );
        }
        await expect(
          manager.reserve(makeInput({ surface: PaygSurface.CODING_AGENT, requestId: 'a-over' })),
        ).rejects.toMatchObject({ code: BillingErrorCode.PAYG_FREE_ALLOWANCE_EXHAUSTED });
      });

      // No free request is taken and no money is held; the platform's cost is still recorded.
      it('never counts a per-unit surface', async () => {
        await expect(
          manager.reserve(makeInput({ surface: PaygSurface.VIDEO, videoSeconds: 8 })),
        ).resolves.toMatchObject({ metered: true, heldMicroUsd: 0 });
        expect(freeAllowance.tryAdmit).not.toHaveBeenCalled();
      });

      it('a retried request reuses its slot instead of taking a second one', async () => {
        usage['findOpenPaygReservation'].mockResolvedValue(
          makeRecord({
            isFreeAllowance: true,
            creditGrantMicroUsd: 0n,
            creditPurchasedMicroUsd: 0n,
          }),
        );

        await expect(manager.reserve(makeInput())).resolves.toMatchObject({ freeAllowance: true });
        expect(freeAllowance.tryAdmit).not.toHaveBeenCalled();
      });
    });
  });
});
