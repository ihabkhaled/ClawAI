import { Test } from '@nestjs/testing';
import { type Mock, vi } from 'vitest';
import {
  ModelCostClass,
  type ModelCostRates,
  PaygBillingMode,
  PaygSurface,
  UserRole,
} from '@claw/shared-types';

import {
  CreditLedgerKind,
  type UserCreditWallet,
  type WeightedUsageRecord,
  WeightedUsageState,
} from '../../../../generated/prisma';
import { RedisService } from '../../../../infrastructure/redis/redis.service';
import { AuthRepository } from '../../../auth/repositories/auth.repository';
import { WeightedUsageRepository } from '../../../quota/repositories/weighted-usage.repository';
import { SystemSettingService } from '../../../system-settings/services/system-setting.service';
import { ConnectorPolicyClient } from '../../clients/connector-policy.client';
import { ModelRateClient } from '../../clients/model-rate.client';
import { CreditLedgerRepository } from '../../repositories/credit-ledger.repository';
import { CreditWalletRepository } from '../../repositories/credit-wallet.repository';
import { CreditBillingModeService } from '../../services/credit-billing-mode.service';
import { ThreadJobBudgetCreditLinkService } from '../../services/thread-job-budget-credit-link.service';
import { PlanCallLimitService } from '../../services/plan-call-limit.service';
import { CreditEventService } from '../../services/credit-event.service';
import { CreditFreeAllowanceService } from '../../services/credit-free-allowance.service';
import { CreditGrantService } from '../../services/credit-grant.service';
import { CreditLateSettleService } from '../../services/credit-late-settle.service';
import { CreditPlanCeilingService } from '../../services/credit-plan-ceiling.service';
import { CreditWalletService } from '../../services/credit-wallet.service';
import {
  type CreditLedgerDraft,
  type CreditMovementStep,
  type CreditReserveInput,
  type PaygRateSnapshot,
} from '../../types/credit.types';
import { CachedSettingsReader } from '@claw/shared-settings';
import {
  createSettingsReader,
  storedRow,
} from '../../../tunable-settings/__tests__/support/settings-reader.helper';
import { CreditReservationManager } from '../credit-reservation.manager';

// Unit metering end to end through the REAL reservation manager and the REAL
// wallet service, over an in-memory wallet + ledger. The property under test is
// the one that was broken: an OpenAI image reports no token usage, so before
// unit metering it reserved against tokens and settled at $0 — a RESERVATION
// row, then a CONSUMPTION row of zero, then the whole hold handed back.

// gpt-image-1, high quality, 1024x1024: $0.167 per image. Token rates carry
// only the text prompt; the image itself is priced per unit so it is never
// counted twice.
const GPT_IMAGE_RATE: PaygRateSnapshot = {
  rates: rates({
    model: 'gpt-image-1',
    inputPerMillionMicroUsd: 5_000_000,
    outputPerMillionMicroUsd: 0,
    imagePerUnitMicroUsd: 167_000,
    costClass: ModelCostClass.PREMIUM,
  }),
  isPriced: true,
  isLocalComputeFallback: false,
  isFallbackRate: false,
};

// Gemini images are token-metered: no per-unit rate, $30/M output.
const GEMINI_IMAGE_RATE: PaygRateSnapshot = {
  rates: rates({
    provider: 'GEMINI',
    model: 'gemini-2.5-flash-image',
    inputPerMillionMicroUsd: 300_000,
    outputPerMillionMicroUsd: 30_000_000,
  }),
  isPriced: true,
  isLocalComputeFallback: false,
  isFallbackRate: false,
};

function rates(overrides: Partial<ModelCostRates>): ModelCostRates {
  return {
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
    effectiveFrom: '2026-09-25T00:00:00.000Z',
    lastVerifiedAt: null,
    source: 'SEED',
    ...overrides,
  };
}

const BALANCE = 1_000_000n; // $1.00 of plan grant

type BigIntWalletField =
  'grantMicroUsd' | 'purchasedMicroUsd' | 'reservedMicroUsd' | 'lifetimeConsumedMicroUsd';

const MOVED_FIELDS: readonly BigIntWalletField[] = [
  'grantMicroUsd',
  'purchasedMicroUsd',
  'reservedMicroUsd',
  'lifetimeConsumedMicroUsd',
];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

/** An in-memory wallet row + ledger that applies increment/decrement for real. */
class FakeWalletStore {
  readonly ledger: CreditLedgerDraft[] = [];
  wallet: UserCreditWallet = {
    id: 'wallet-1',
    userId: 'user-1',
    grantMicroUsd: BALANCE,
    purchasedMicroUsd: 0n,
    reservedMicroUsd: 0n,
    periodGrantMicroUsd: BALANCE,
    periodGrantPlanId: null,
    periodGrantPercentBps: null,
    periodGrantPriceVersionId: null,
    paidPeriodStartAt: null,
    periodKey: '2026-09',
    grantResetsAt: new Date('2026-10-01T00:00:00.000Z'),
    lifetimeGrantedMicroUsd: BALANCE,
    lifetimePurchasedMicroUsd: 0n,
    lifetimeConsumedMicroUsd: 0n,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  ensure = vi.fn(() => Promise.resolve(this.wallet));

  applyMovements = vi.fn(
    async (
      _walletId: string,
      steps: readonly CreditMovementStep[],
      gate?: (tx: never) => Promise<number>,
    ) => {
      // Like the real repository: the hold's state change runs first and a gate that changed no row writes nothing.
      if (gate !== undefined && (await gate(undefined as never)) === 0) {
        return null;
      }
      for (const step of steps) {
        const update: unknown = step.walletUpdate;
        for (const field of MOVED_FIELDS) {
          const operation: unknown = isRecord(update) ? update[field] : undefined;
          if (!isRecord(operation)) {
            continue;
          }
          const increment = operation['increment'];
          const decrement = operation['decrement'];
          if (typeof increment === 'bigint') {
            this.wallet = { ...this.wallet, [field]: this.wallet[field] + increment };
          }
          if (typeof decrement === 'bigint') {
            this.wallet = { ...this.wallet, [field]: this.wallet[field] - decrement };
          }
        }
        this.ledger.push(step.ledger);
      }
      return this.wallet;
    },
  );
}

function usageRecord(overrides: Partial<WeightedUsageRecord>): WeightedUsageRecord {
  return {
    id: 'row-1',
    userId: 'user-1',
    planId: null,
    clientKind: null,
    subscriptionId: null,
    platformCostKey: null,
    reservationId: 'res-1',
    requestId: 'gen-1',
    provider: 'OPENAI',
    model: 'gpt-image-1',
    workflow: null,
    rawInputTokens: 0,
    rawCachedTokens: 0,
    rawCacheWriteTokens: 0,
    rawReasoningTokens: 0,
    rawOutputTokens: 0,
    toolCallCount: 0,
    isPayg: true,
    creditGrantMicroUsd: 0n,
    creditPurchasedMicroUsd: 0n,
    isFreeAllowance: false,
    weightedTokens: 0,
    estimatedCostMicroUsd: 0n,
    actualCostMicroUsd: null,
    mediaMarginBps: null,
    chargedMicroUsd: null,
    currency: 'USD',
    state: WeightedUsageState.RESERVED,
    dayKey: '2026-09-25',
    weekKey: '2026-W39',
    monthKey: '2026-09',
    billingPeriodKey: null,
    createdAt: new Date(),
    finalizedAt: null,
    ...overrides,
  };
}

function imageReserve(overrides: Partial<CreditReserveInput> = {}): CreditReserveInput {
  return {
    userId: 'user-1',
    requestId: 'gen-1',
    provider: 'OPENAI',
    model: 'gpt-image-1',
    surface: PaygSurface.IMAGE,
    workflow: null,
    promptTokens: 0,
    cachedPromptTokens: 0,
    requestedMaxOutputTokens: 8192,
    imageUnits: 1,
    ...overrides,
  };
}

describe('CreditReservationManager — unit metering', () => {
  let store: FakeWalletStore;
  let findRate: Mock;
  let held: WeightedUsageRecord | null;
  let manager: CreditReservationManager;

  beforeEach(async () => {
    store = new FakeWalletStore();
    findRate = vi.fn().mockResolvedValue(GPT_IMAGE_RATE);
    held = null;

    const usage = {
      findOpenPaygReservation: vi.fn().mockResolvedValue(null),
      findOpenPlatformReservation: vi.fn().mockResolvedValue(null),
      createReservation: vi.fn(
        (params: {
          reservationId: string;
          input: { creditGrantMicroUsd: bigint; creditPurchasedMicroUsd: bigint };
        }) => {
          held = usageRecord({
            reservationId: params.reservationId,
            creditGrantMicroUsd: params.input.creditGrantMicroUsd,
            creditPurchasedMicroUsd: params.input.creditPurchasedMicroUsd,
          });
          return Promise.resolve(held);
        },
      ),
      findByReservationId: vi.fn(() => Promise.resolve(held)),
      markFinalized: vi.fn().mockResolvedValue(1),
      markReleased: vi.fn().mockResolvedValue(1),
      deleteByReservationId: vi.fn().mockResolvedValue(undefined),
    };

    const marginOff = createSettingsReader(() =>
      Promise.resolve([storedRow('auth.mediaMarginBps', '0')]),
    );
    await marginOff.refresh();
    const module = await Test.createTestingModule({
      providers: [
        CreditReservationManager,
        CreditWalletService,
        { provide: CreditWalletRepository, useValue: store },
        {
          provide: RedisService,
          useValue: {
            getClient: () => ({
              eval: vi.fn().mockResolvedValue([1, '', '0', '0']),
              mget: vi.fn().mockResolvedValue([null, null]),
            }),
          },
        },
        {
          provide: CreditGrantService,
          useValue: {
            ensureCurrentPeriod: vi.fn(() =>
              Promise.resolve({ wallet: store.wallet, availableMicroUsd: BALANCE }),
            ),
          },
        },
        { provide: ModelRateClient, useValue: { findRate } },
        {
          provide: ConnectorPolicyClient,
          useValue: { getPolicy: vi.fn().mockResolvedValue({ OPENAI: true, GEMINI: true }) },
        },
        {
          provide: SystemSettingService,
          useValue: {
            isEnabled: vi.fn().mockResolvedValue(true),
            get: vi.fn().mockResolvedValue(null),
          },
        },
        { provide: WeightedUsageRepository, useValue: usage },
        {
          provide: AuthRepository,
          useValue: {
            findUserById: vi.fn().mockResolvedValue({ id: 'user-1', role: UserRole.USER }),
          },
        },
        {
          provide: CreditEventService,
          useValue: { publishBalanceState: vi.fn().mockResolvedValue(undefined) },
        },
        {
          provide: CreditBillingModeService,
          useValue: { resolve: vi.fn().mockResolvedValue(PaygBillingMode.PAYG) },
        },
        { provide: PlanCallLimitService, useValue: { resolve: vi.fn().mockResolvedValue(null) } },
        {
          provide: ThreadJobBudgetCreditLinkService,
          useValue: {
            spendCeilingMicroUsd: vi.fn().mockResolvedValue(undefined),
            settleForReservation: vi.fn().mockResolvedValue(undefined),
          },
        },
        {
          provide: CreditLedgerRepository,
          useValue: {
            findReservationAttribution: vi
              .fn()
              .mockResolvedValue({ surface: PaygSurface.IMAGE, workflow: null }),
          },
        },
        // Per-unit surfaces are never eligible for the free allowance (ADR-142).
        {
          provide: CreditFreeAllowanceService,
          useValue: { tryAdmit: vi.fn(), resolvePolicy: vi.fn().mockResolvedValue(null) },
        },
        // These cases are about unit metering, so the media margin is switched off here; credit-media-margin.spec.ts covers it.
        { provide: CachedSettingsReader, useValue: marginOff },
        { provide: CreditLateSettleService, useValue: { book: vi.fn().mockResolvedValue(null) } },
        {
          provide: CreditPlanCeilingService,
          useValue: {
            assertUnderCeiling: vi.fn(),
            isReached: vi.fn().mockResolvedValue(false),
            isTokenWindowShort: vi.fn().mockResolvedValue(false),
          },
        },
      ],
    }).compile();

    manager = module.get(CreditReservationManager);
  });

  it('holds the per-image price at reserve, sized on the expected image count', async () => {
    const outcome = await manager.reserve(imageReserve());

    expect(outcome).toMatchObject({ metered: true, heldMicroUsd: 167_000, clamped: false });
    expect(store.ledger).toHaveLength(1);
    expect(store.ledger[0]).toMatchObject({
      kind: CreditLedgerKind.RESERVATION,
      amountMicroUsd: -167_000n,
    });
  });

  it('sizes the hold on imageUnits — two images hold twice the price', async () => {
    await manager.reserve(imageReserve({ imageUnits: 2 }));

    expect(store.ledger[0]).toMatchObject({ amountMicroUsd: -334_000n });
  });

  it('writes RESERVATION then a NON-ZERO CONSUMPTION for an OpenAI image (surface IMAGE)', async () => {
    const outcome = await manager.reserve(imageReserve());
    if (!outcome.metered) {
      throw new Error('expected a metered hold');
    }

    await manager.finalize({
      reservationId: outcome.reservationId,
      promptTokens: 0,
      completionTokens: 0,
      cachedPromptTokens: 0,
      reasoningTokens: 0,
      toolCalls: 0,
      searchCalls: 0,
      imageUnits: 1,
    });

    const kinds = store.ledger.map((row) => row.kind);
    expect(kinds[0]).toBe(CreditLedgerKind.RESERVATION);
    const consumption = store.ledger.find((row) => row.kind === CreditLedgerKind.CONSUMPTION);
    expect(consumption).toMatchObject({
      amountMicroUsd: -167_000n,
      surface: PaygSurface.IMAGE,
      provider: 'OPENAI',
      model: 'gpt-image-1',
    });
    expect(store.wallet.grantMicroUsd).toBe(BALANCE - 167_000n);
    expect(store.wallet.reservedMicroUsd).toBe(0n);
    expect(store.wallet.lifetimeConsumedMicroUsd).toBe(167_000n);
  });

  it('settles at zero when the provider returned no image (0 measured units)', async () => {
    const outcome = await manager.reserve(imageReserve());
    if (!outcome.metered) {
      throw new Error('expected a metered hold');
    }

    await manager.finalize({
      reservationId: outcome.reservationId,
      promptTokens: 0,
      completionTokens: 0,
      cachedPromptTokens: 0,
      reasoningTokens: 0,
      toolCalls: 0,
      searchCalls: 0,
      imageUnits: 0,
    });

    expect(store.wallet.grantMicroUsd).toBe(BALANCE);
    expect(store.wallet.reservedMicroUsd).toBe(0n);
  });

  it('releases exactly once when the provider throws', async () => {
    const outcome = await manager.reserve(imageReserve());
    if (!outcome.metered) {
      throw new Error('expected a metered hold');
    }

    await manager.release(outcome.reservationId, 'PROVIDER_ERROR');

    const releases = store.ledger.filter(
      (row) => row.kind === CreditLedgerKind.RESERVATION_RELEASE,
    );
    expect(releases).toHaveLength(1);
    expect(releases[0]).toMatchObject({ amountMicroUsd: 167_000n });
    expect(store.ledger.some((row) => row.kind === CreditLedgerKind.CONSUMPTION)).toBe(false);
    expect(store.wallet.grantMicroUsd).toBe(BALANCE);
    expect(store.wallet.reservedMicroUsd).toBe(0n);
  });

  it('still settles a Gemini image on its tokens (no per-unit rate)', async () => {
    findRate.mockResolvedValue(GEMINI_IMAGE_RATE);
    const outcome = await manager.reserve(
      imageReserve({ provider: 'GEMINI', model: 'gemini-2.5-flash-image' }),
    );
    if (!outcome.metered) {
      throw new Error('expected a metered hold');
    }

    await manager.finalize({
      reservationId: outcome.reservationId,
      promptTokens: 24,
      completionTokens: 1_310,
      cachedPromptTokens: 0,
      reasoningTokens: 0,
      toolCalls: 0,
      searchCalls: 0,
      imageUnits: 1,
    });

    // 24 × $0.30/M → 8 (ceil) + 1,310 × $30/M = 39,300. The image unit adds
    // nothing because Gemini publishes no per-image rate.
    const consumption = store.ledger.find((row) => row.kind === CreditLedgerKind.CONSUMPTION);
    expect(consumption).toMatchObject({ amountMicroUsd: -39_308n });
  });

  it('settles an old-shape finalize (no unit fields) on tokens alone', async () => {
    findRate.mockResolvedValue({ ...GPT_IMAGE_RATE, rates: rates({}) });
    const outcome = await manager.reserve(
      imageReserve({ model: 'gpt-5', surface: PaygSurface.CHAT, promptTokens: 1_000 }),
    );
    if (!outcome.metered) {
      throw new Error('expected a metered hold');
    }

    await manager.finalize({
      reservationId: outcome.reservationId,
      promptTokens: 1_000,
      completionTokens: 2_000,
      cachedPromptTokens: 0,
      reasoningTokens: 0,
      toolCalls: 0,
      searchCalls: 0,
    });

    const consumption = store.ledger.find((row) => row.kind === CreditLedgerKind.CONSUMPTION);
    expect(consumption).toMatchObject({ amountMicroUsd: -21_000n });
  });

  it('writes no ledger row at all for a local provider', async () => {
    const outcome = await manager.reserve(imageReserve({ provider: 'LLAMACPP' }));

    expect(outcome.metered).toBe(false);
    expect(store.ledger).toHaveLength(0);
    expect(findRate).not.toHaveBeenCalled();
  });

  it('holds and settles transcription seconds and tts characters at their rates', async () => {
    findRate.mockResolvedValue({
      ...GPT_IMAGE_RATE,
      rates: rates({
        model: 'speech-fixture',
        inputPerMillionMicroUsd: 0,
        outputPerMillionMicroUsd: 0,
        audioPerUnitMicroUsd: 100,
        ttsPerCharacterMicroUsd: 15,
      }),
    });
    const outcome = await manager.reserve(
      imageReserve({ imageUnits: 0, audioSeconds: 600, ttsCharacters: 2_000 }),
    );
    if (!outcome.metered) {
      throw new Error('expected a metered hold');
    }
    // 600 s × 100 + 2,000 chars × 15 = 90,000
    expect(outcome.heldMicroUsd).toBe(90_000);

    await manager.finalize({
      reservationId: outcome.reservationId,
      promptTokens: 0,
      completionTokens: 0,
      cachedPromptTokens: 0,
      reasoningTokens: 0,
      toolCalls: 0,
      searchCalls: 0,
      audioSeconds: 300,
      ttsCharacters: 1_000,
    });

    const consumption = store.ledger.find((row) => row.kind === CreditLedgerKind.CONSUMPTION);
    expect(consumption).toMatchObject({ amountMicroUsd: -45_000n });
  });

  describe('vendor code runs', () => {
    // Fixture figures only: the chat model is priced 1 / 10 dollars per million tokens and a run costs 50,000.
    const withCodeRate = (codeRunPerUnitMicroUsd: number | null): PaygRateSnapshot => ({
      ...GPT_IMAGE_RATE,
      rates: rates({ model: 'gpt-5', codeRunPerUnitMicroUsd }),
    });

    async function settleRuns(codeRuns: number, rate: PaygRateSnapshot): Promise<bigint> {
      findRate.mockResolvedValue(rate);
      const outcome = await manager.reserve(
        imageReserve({ model: 'gpt-5', surface: PaygSurface.CHAT, promptTokens: 1_000 }),
      );
      if (!outcome.metered) {
        throw new Error('expected a metered hold');
      }
      await manager.finalize({
        reservationId: outcome.reservationId,
        promptTokens: 1_000,
        completionTokens: 0,
        cachedPromptTokens: 0,
        reasoningTokens: 0,
        toolCalls: 0,
        searchCalls: 0,
        codeRuns,
      });
      const consumption = store.ledger.find((row) => row.kind === CreditLedgerKind.CONSUMPTION);
      return -(consumption?.amountMicroUsd ?? 0n);
    }

    it('charges the tokens plus runs times the code-run rate, with no margin', async () => {
      // 1,000 prompt tokens at $1/M = 1,000, plus 1 run = 50,000.
      expect(await settleRuns(1, withCodeRate(50_000))).toBe(51_000n);
    });

    it('charges nothing for runs on a known zero rate (Gemini runs code free)', async () => {
      expect(await settleRuns(3, withCodeRate(0))).toBe(1_000n);
    });

    it('charges the whole hold when runs happened but the card has no code-run rate', async () => {
      const outcome = await settleRuns(1, withCodeRate(null));
      // The hold sized on the 8,192 output tokens it could produce: 1,000 + 81,920.
      expect(outcome).toBe(82_920n);
      expect(store.wallet.reservedMicroUsd).toBe(0n);
    });

    it('is never charged when no run happened, even without a rate', async () => {
      expect(await settleRuns(0, withCodeRate(null))).toBe(1_000n);
    });

    it('never charges more than the hold, however many runs are reported', async () => {
      // 5 runs would be 250,000; the hold is 82,920.
      expect(await settleRuns(5, withCodeRate(50_000))).toBe(82_920n);
    });

    it('settles once: a replayed finalize moves nothing a second time', async () => {
      findRate.mockResolvedValue(withCodeRate(50_000));
      const outcome = await manager.reserve(
        imageReserve({ model: 'gpt-5', surface: PaygSurface.CHAT, promptTokens: 1_000 }),
      );
      if (!outcome.metered) {
        throw new Error('expected a metered hold');
      }
      const finalizeInput = {
        reservationId: outcome.reservationId,
        promptTokens: 1_000,
        completionTokens: 0,
        cachedPromptTokens: 0,
        reasoningTokens: 0,
        toolCalls: 0,
        searchCalls: 0,
        codeRuns: 1,
      };
      await manager.finalize(finalizeInput);
      const after = store.wallet.grantMicroUsd;
      // The database gate (RESERVED -> FINALIZED) now matches no row, so the wallet transaction writes nothing.
      store.applyMovements.mockImplementationOnce(() => Promise.resolve(null));
      await manager.finalize(finalizeInput);
      expect(store.wallet.grantMicroUsd).toBe(after);
    });
  });
});
