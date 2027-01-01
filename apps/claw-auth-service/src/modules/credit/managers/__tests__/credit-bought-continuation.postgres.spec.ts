// Past the plan's monthly money limit on BOUGHT credit (REQ-QUOTA-001), run through the REAL reservation manager,
// wallet, ledger, entitlement read and usage rows on a REAL PostgreSQL and a REAL Redis. Only the price lookup,
// the connector policy and the event bus are replaced. Opt-in: BOUGHT_CREDIT_PG=1 starts two throwaway containers
// and removes them again; without it, or with no docker daemon, the file is skipped.
import { randomUUID } from 'node:crypto';
import { BillingErrorCode, type PaygReservationOutcome, PaygSurface } from '@claw/shared-types';
import { requireRow } from '@claw/shared-utilities';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { RedisService } from '../../../../infrastructure/redis/redis.service';
import { AuthRepository } from '../../../auth/repositories/auth.repository';
import { EntitlementsService } from '../../../entitlements/services/entitlements.service';
import {
  assignPlan,
  createUser,
  dockerAvailable,
  DOLLAR,
  ledgerOf,
  type MoneyStack,
  openStack,
  removeContainers,
  type StackUrls,
  startDatabases,
  topUp,
} from '../../../deep-research-allowance/__tests__/deep-research-money.harness';
import { PlansRepository } from '../../../plans/repositories/plans.repository';
import { QuotaService } from '../../../quota/services/quota.service';
import { WeightedUsageRepository } from '../../../quota/repositories/weighted-usage.repository';
import { SystemSettingRepository } from '../../../system-settings/repositories/system-setting.repository';
import { SystemSettingService } from '../../../system-settings/services/system-setting.service';
import { CreditLedgerRepository } from '../../repositories/credit-ledger.repository';
import { CreditPlanCeilingService } from '../../services/credit-plan-ceiling.service';
import { type CreditReserveInput } from '../../types/credit.types';
import { CreditReservationManager } from '../credit-reservation.manager';

const ENABLED =
  process.env['BOUGHT_CREDIT_PG'] === '1' &&
  (process.env['DEEP_RESEARCH_MATRIX_PG_URL'] !== undefined || dockerAvailable());

// $1 per million input, $10 per million output: 100_000 output tokens hold exactly $1.
const rate = {
  isPriced: true,
  isLocalComputeFallback: false,
  isFallbackRate: false,
  rates: {
    inputPerMillionMicroUsd: 1_000_000,
    outputPerMillionMicroUsd: 10_000_000,
    imagePerUnitMicroUsd: 40_000,
    videoPerUnitMicroUsd: 100_000,
    audioPerUnitMicroUsd: 100,
    ttsPerCharacterMicroUsd: 15,
  },
};

describe.skipIf(!ENABLED)('bought credit past the monthly money limit on real databases', () => {
  let stack: MoneyStack;
  let urls: StackUrls;
  let manager: CreditReservationManager;
  let unpriced = false;
  let billedInCredit = false;
  let settings: SystemSettingService;

  const input = (userId: string, over: Partial<CreditReserveInput> = {}): CreditReserveInput => ({
    userId,
    requestId: randomUUID(),
    provider: 'GEMINI',
    model: 'free-connector-model',
    surface: PaygSurface.CHAT,
    workflow: null,
    promptTokens: 0,
    cachedPromptTokens: 0,
    requestedMaxOutputTokens: 100_000,
    ...over,
  });

  /** A user on a paid plan whose platform-paid spend this month has passed the plan's ceiling. */
  const userAtLimit = async (bought: bigint, grant = 0n): Promise<string> => {
    const userId = await createUser(stack);
    const planId = await assignPlan(stack, userId, 'pro');
    const plan = requireRow(
      await stack.prisma.orm.public.Plan.where({ id: planId }).first(),
      'Plan',
    );
    const month = new Date().toISOString().slice(0, 7);
    const id = randomUUID();
    await stack.prisma.orm.public.WeightedUsageRecord.create({
      userId,
      reservationId: id,
      requestId: id,
      provider: 'OLLAMA',
      model: 'm',
      actualCostMicroUsd: plan.monthlyProviderCostCeilingMicroUsd ?? 0n,
      state: 'FINALIZED',
      dayKey: `${month}-01`,
      weekKey: '2026-W52',
      monthKey: month,
    });
    // The period's grant is set to exactly what the test wants to have been included with the plan.
    await stack.grants.ensureCurrentPeriod(userId);
    requireRow(
      await stack.prisma.orm.public.UserCreditWallet.where({ userId }).updateFirst({
        grantMicroUsd: grant,
      }),
      'UserCreditWallet',
    );
    if (bought > 0n) await topUp(stack, userId, bought);
    return userId;
  };

  const settled = async (
    userId: string,
    outcomes: PromiseSettledResult<PaygReservationOutcome>[],
  ) => {
    const held = outcomes.flatMap((o) =>
      o.status === 'fulfilled' && o.value.metered ? [o.value] : [],
    );
    const codes = outcomes.flatMap((o) =>
      o.status === 'rejected' ? [(o.reason as { code?: string }).code] : [],
    );
    return { held, codes, ledger: await ledgerOf(stack, userId) };
  };

  beforeAll(async () => {
    urls = await startDatabases();
    stack = await openStack(urls);
    const p = stack.prisma as never;
    const redis = new RedisService(stack.redis);
    settings = new SystemSettingService(new SystemSettingRepository(p));
    const usage = new WeightedUsageRepository(p);
    const quota = new QuotaService(redis, {} as never, usage, {} as never);
    const ledger = new CreditLedgerRepository(p);
    manager = new CreditReservationManager(
      redis,
      stack.wallets,
      stack.grants,
      {
        findRate: async () => Promise.resolve(unpriced ? { ...rate, isPriced: false } : rate),
      } as never,
      { getPolicy: async () => Promise.resolve({ GEMINI: billedInCredit }) } as never,
      settings,
      usage,
      new AuthRepository(p),
      { publishBalanceState: async () => Promise.resolve() } as never,
      ledger,
      { resolvePolicy: async () => Promise.resolve(null) } as never,
      { resolve: async () => Promise.resolve('PAYG') } as never,
      {
        settleForReservation: async () => Promise.resolve(),
        spendCeilingMicroUsd: async () => Promise.resolve(undefined),
      } as never,
      { resolve: async () => Promise.resolve(null) } as never,
      { get: (s: { default: number }) => s.default } as never,
      { book: async () => Promise.resolve(null) } as never,
      new CreditPlanCeilingService(new PlansRepository(p), quota, settings),
    );
  }, 300_000);

  afterAll(async () => {
    await stack?.stop();
    await removeContainers(urls?.owned ?? []);
  }, 60_000);

  // Billing on, with this connector not billed in credit, unless a test says otherwise.
  beforeEach(async () => {
    await credits(true);
    billedInCredit = false;
  });

  it('lets ten parallel calls hold no more than the bought credit, and names the limit to the rest', async () => {
    const userId = await userAtLimit(3n * DOLLAR);
    const outcomes = await Promise.allSettled(
      Array.from({ length: 10 }, async () => manager.reserve(input(userId))),
    );
    const { held, codes, ledger } = await settled(userId, outcomes);
    const total = held.reduce((sum, hold) => sum + BigInt(hold.heldMicroUsd), 0n);
    expect(total).toBeGreaterThan(0n);
    expect(total).toBeLessThanOrEqual(3n * DOLLAR);
    expect(ledger.reserved).toBe(total);
    expect(new Set(codes)).toEqual(new Set([BillingErrorCode.PROVIDER_COST_BUDGET_EXCEEDED]));
  });

  it('lets parallel job holds take no more than the day, whatever credit was bought', async () => {
    const userId = await userAtLimit(3n * DOLLAR);
    const quota = new QuotaService(
      new RedisService(stack.redis),
      {} as never,
      new WeightedUsageRepository(stack.prisma as never),
      { get: (s: { default: number }) => s.default } as never,
    );
    const limits = {
      dailyLimit: 3_000,
      providerCostCeilingMicroUsd: null,
      boughtCreditContinues: true,
    };

    const answers = await Promise.all(
      Array.from({ length: 10 }, async (_unused, index) =>
        quota.reserveForJob(userId, limits, 1_000, `${userId}-job-${String(index)}`),
      ),
    );

    expect(answers.filter((answer) => answer.ok)).toHaveLength(3);
  });

  it('refuses a new job hold at the money limit whatever credit was bought, and answers a taken one', async () => {
    const userId = await userAtLimit(3n * DOLLAR);
    const p = stack.prisma as never;
    const quota = new QuotaService(
      new RedisService(stack.redis),
      {} as never,
      new WeightedUsageRepository(p),
      { get: (s: { default: number }) => s.default } as never,
    );
    const entitlements = new EntitlementsService(
      new AuthRepository(p),
      {} as never,
      new PlansRepository(p),
      quota,
      stack.wallets as never,
      settings,
      {} as never,
      { accessFor: () => Promise.resolve({ hiddenModels: [], creditUnlockedModels: [] }) } as never,
    );
    const onPlan = async (slug: string): Promise<bigint> => {
      const planId = await assignPlan(stack, userId, slug);
      requireRow(
        await stack.prisma.orm.public.User.where({ id: userId }).updateFirst({
          activePlanId: planId,
        }),
        'User',
      );
      const plan = requireRow(
        await stack.prisma.orm.public.Plan.where({ id: planId }).first(),
        'Plan',
      );
      return plan.monthlyProviderCostCeilingMicroUsd ?? 0n;
    };
    const spend = async (actualCostMicroUsd: bigint): Promise<void> => {
      await stack.prisma.orm.public.WeightedUsageRecord.where({ userId }).updateAndCount({
        actualCostMicroUsd,
      });
    };
    const hold = async (holdId: string) => {
      const { isAdmin: _isAdmin, ...limits } = await entitlements.resolveDailyLimit(userId);
      return quota.reserveForJob(userId, limits, 10, `${userId}-${holdId}`);
    };
    const parallel = async (prefix: string) =>
      Promise.all(
        Array.from({ length: 10 }, async (_u, index) => hold(`${prefix}${String(index)}`)),
      );

    const starter = await onPlan('starter');
    await spend(starter - 1n);
    expect((await hold('started')).ok).toBe(true);
    await spend(starter);

    const refused = await parallel('late');
    expect(refused.map((answer) => [answer.ok, 'providerCostReached' in answer])).toEqual(
      Array.from({ length: 10 }, () => [false, true]),
    );
    // The call the job already holds is answered again, so running work finishes.
    expect((await hold('started')).ok).toBe(true);

    const pro = await onPlan('pro');
    expect(pro).toBeGreaterThan(starter);
    expect((await parallel('upgraded')).every((answer) => answer.ok)).toBe(true);
    await spend(pro);
    expect((await parallel('after')).some((answer) => answer.ok)).toBe(false);
    expect((await hold('upgraded0')).ok).toBe(true);
  });

  it('charges the bought bucket only, leaves the grant, and releases the rest', async () => {
    const userId = await userAtLimit(5n * DOLLAR, 2n * DOLLAR);
    const first = await manager.reserve(input(userId));
    const second = await manager.reserve(input(userId));
    if (!first.metered || !second.metered) throw new Error('expected holds');
    const usage = { promptTokens: 0, cachedPromptTokens: 0, reasoningTokens: 0 };
    await manager.finalize({
      reservationId: first.reservationId,
      ...usage,
      completionTokens: 30_000,
      toolCalls: 0,
      searchCalls: 0,
      codeRuns: 0,
    } as never);
    await manager.release(second.reservationId, 'PROVIDER_ERROR');
    const ledger = await ledgerOf(stack, userId);
    expect(ledger.reserved).toBe(0n);
    expect(ledger.wallet.purchased).toBe(5n * DOLLAR - 300_000n);
    expect(ledger.wallet.grant).toBe(2n * DOLLAR);
    const rows = await stack.prisma.orm.public.CreditLedgerEntry.where({
      userId,
      kind: 'CONSUMPTION',
    }).all();
    expect(rows.map((r) => [r.purchasedDeltaMicroUsd, r.grantDeltaMicroUsd])).toEqual([
      [-300_000n, 0n],
    ]);
    // Paid from credit: the month's platform-paid sum did not move.
    const before = requireRow(
      await stack.prisma.orm.public.Plan.where({ slug: 'pro' }).first(),
      'Plan',
    );
    await expect(
      new WeightedUsageRepository(stack.prisma as never).sumPlatformCostMicroUsd(
        userId,
        new Date(),
      ),
    ).resolves.toBe(before.monthlyProviderCostCeilingMicroUsd);
  });

  it('holds one of two calls of an ended trial with credit for one, and never the plan grant', async () => {
    const userId = await createUser(stack);
    await assignPlan(stack, userId, 'free');
    await stack.prisma.orm.public.UserPlanAssignment.where({
      userId,
      status: 'ACTIVE',
    }).updateAndCount({ entitlementValidUntil: new Date(Date.now() - 1000) });
    await stack.grants.ensureCurrentPeriod(userId);
    requireRow(
      await stack.prisma.orm.public.UserCreditWallet.where({ userId }).updateFirst({
        grantMicroUsd: 4n * DOLLAR,
      }),
      'UserCreditWallet',
    );
    await topUp(stack, userId, DOLLAR);
    billedInCredit = true;

    const outcomes = await Promise.allSettled([
      manager.reserve(input(userId)),
      manager.reserve(input(userId)),
    ]);

    const { held, codes, ledger } = await settled(userId, outcomes);
    expect(held).toHaveLength(1);
    expect(codes).toHaveLength(1);
    expect(ledger.reserved).toBe(DOLLAR);
    expect(ledger.wallet.grant).toBe(4n * DOLLAR);
  });

  it('refuses a user whose only credit came with the plan', async () => {
    const userId = await userAtLimit(0n, 4n * DOLLAR);
    await expect(manager.reserve(input(userId))).rejects.toMatchObject({
      code: BillingErrorCode.PROVIDER_COST_BUDGET_EXCEEDED,
    });
    expect((await ledgerOf(stack, userId)).reserved).toBe(0n);
  });

  it('spends bought credit only, also on a connector billed in credit, and never the plan grant', async () => {
    billedInCredit = true;
    const userId = await userAtLimit(3n * DOLLAR, 4n * DOLLAR);
    await expect(manager.reserve(input(userId))).resolves.toMatchObject({ metered: true });
    const holds = await stack.prisma.orm.public.WeightedUsageRecord.where({ userId, isPayg: true })
      .select('creditGrantMicroUsd', 'creditPurchasedMicroUsd')
      .all();
    expect(holds).toEqual([{ creditGrantMicroUsd: 0n, creditPurchasedMicroUsd: DOLLAR }]);

    const grantOnly = await userAtLimit(0n, 4n * DOLLAR);
    await expect(manager.reserve(input(grantOnly))).rejects.toMatchObject({
      code: BillingErrorCode.PROVIDER_COST_BUDGET_EXCEEDED,
    });
  });

  it('gives the same hold back to a repeated request', async () => {
    const userId = await userAtLimit(3n * DOLLAR);
    const request = input(userId);
    const first = await manager.reserve(request);
    const again = await manager.reserve(request);
    expect(again).toMatchObject({ reservationId: first.metered ? first.reservationId : '' });
    expect((await ledgerOf(stack, userId)).reserved).toBe(DOLLAR);
  });

  it('neither refuses nor charges an Ollama cloud model with no published price', async () => {
    const userId = await userAtLimit(3n * DOLLAR);
    unpriced = true;
    try {
      await expect(manager.reserve(input(userId, { provider: 'OLLAMA' }))).resolves.toMatchObject({
        metered: false,
      });
    } finally {
      unpriced = false;
    }
    expect((await ledgerOf(stack, userId)).reserved).toBe(0n);
  });

  // The kill switch `payg.credit.enabled`: no row is production's state, so nobody is debited.
  const credits = async (on: boolean): Promise<void> => {
    billedInCredit = on;
    const key = 'payg.credit.enabled';
    await stack.prisma.orm.public.SystemSetting.where({ key }).deleteAndCount();
    if (on) await stack.prisma.orm.public.SystemSetting.create({ key, value: 'true' });
    // The service keeps a value for a while; a test reads the new one at once.
    (Reflect.get(settings, 'cache') as Map<string, unknown>).clear();
  };

  const spent = async (userId: string): Promise<bigint> =>
    new WeightedUsageRepository(stack.prisma as never).sumPlatformCostMicroUsd(userId, new Date());

  /** A user with bought credit who has spent nothing yet. */
  const freshUser = async (): Promise<string> => {
    const userId = await createUser(stack);
    await assignPlan(stack, userId, 'pro');
    await topUp(stack, userId, 5n * DOLLAR);
    return userId;
  };

  const settle = async (
    reservationId: string,
    measured: Record<string, number>,
  ): Promise<unknown> =>
    manager.finalize({
      reservationId,
      promptTokens: 0,
      completionTokens: 0,
      cachedPromptTokens: 0,
      reasoningTokens: 0,
      toolCalls: 0,
      searchCalls: 0,
      codeRuns: 0,
      ...measured,
    } as never);

  const holdOf = async (request: CreditReserveInput): Promise<string> => {
    const outcome = await manager.reserve(request);
    if (!outcome.metered) throw new Error('expected a cost record');
    return outcome.reservationId;
  };

  describe('with credit billing switched off', () => {
    it.each([
      [PaygSurface.IMAGE, { imageUnits: 2 }, 80_000n],
      [PaygSurface.VIDEO, { videoSeconds: 8 }, 800_000n],
      [PaygSurface.TTS, { ttsCharacters: 1_000 }, 15_000n],
      [PaygSurface.TRANSCRIPTION, { audioSeconds: 60 }, 6_000n],
      [PaygSurface.TRANSCRIPTION_READ, { audioSeconds: 30 }, 3_000n],
    ])('counts the real cost of a %s call and debits nothing', async (surface, units, cost) => {
      await credits(false);
      const userId = await freshUser();
      const id = await holdOf(input(userId, { surface, ...units, requestedMaxOutputTokens: 1 }));
      // Running, it already counts at its expected cost (the units and one nominal token).
      await expect(spent(userId)).resolves.toBe(cost + 10n);

      await expect(settle(id, units)).resolves.toMatchObject({ settled: true });
      await settle(id, units);

      await expect(spent(userId)).resolves.toBe(cost);
      const ledger = await ledgerOf(stack, userId);
      expect([ledger.reserved, ledger.wallet.purchased]).toEqual([0n, 5n * DOLLAR]);
      await expect(
        new WeightedUsageRepository(stack.prisma as never).countSettledHolds(userId, [id]),
      ).resolves.toBe(1);
    });

    it('records a 3 second clip at 3 times the price per second', async () => {
      await credits(false);
      const userId = await freshUser();
      const id = await holdOf(input(userId, { surface: PaygSurface.VIDEO, videoSeconds: 3 }));

      await settle(id, { videoSeconds: 3 });

      await expect(spent(userId)).resolves.toBe(3n * 100_000n);
    });

    it('writes one record for a repeated request and no cost for a released one', async () => {
      await credits(false);
      const userId = await freshUser();
      const request = input(userId, { surface: PaygSurface.IMAGE, imageUnits: 1 });
      const id = await holdOf(request);
      await expect(holdOf(request)).resolves.toBe(id);
      await manager.release(id, 'PROVIDER_ERROR');
      await expect(spent(userId)).resolves.toBe(0n);
    });

    it('does not let a burst of parallel calls, none of them settled, run past the plan limit', async () => {
      await credits(false);
      const userId = await freshUser();
      const plan = requireRow(
        await stack.prisma.orm.public.Plan.where({ slug: 'pro' }).first(),
        'Plan',
      );
      const ceiling = plan.monthlyProviderCostCeilingMicroUsd ?? 0n;
      // Each clip is worth a quarter of the plan's limit, and no settlement ever arrives.
      const clip = { surface: PaygSurface.VIDEO, videoSeconds: Number(ceiling / 4n / 100_000n) };
      const codes: unknown[] = [];
      for (let i = 0; i < 8; i += 1) {
        await manager.reserve(input(userId, clip)).catch((error: { code?: string }) => {
          codes.push(error.code);
        });
      }
      expect(codes.length).toBeGreaterThanOrEqual(3);
      expect(new Set(codes)).toEqual(new Set([BillingErrorCode.PROVIDER_COST_BUDGET_EXCEEDED]));
    });

    it('refuses at the limit whatever credit was bought, and takes none of it', async () => {
      await credits(false);
      const userId = await userAtLimit(5n * DOLLAR);
      for (const surface of [PaygSurface.CHAT, PaygSurface.IMAGE, PaygSurface.VIDEO]) {
        await expect(manager.reserve(input(userId, { surface }))).rejects.toMatchObject({
          code: BillingErrorCode.PROVIDER_COST_BUDGET_EXCEEDED,
        });
      }
      const ledger = await ledgerOf(stack, userId);
      expect([ledger.reserved, ledger.wallet.purchased]).toEqual([0n, 5n * DOLLAR]);
    });
  });

  describe('when billing is switched on in the middle of a month', () => {
    it('keeps what was counted, counts nothing twice and debits only what follows', async () => {
      await credits(false);
      const userId = await freshUser();
      const image = { surface: PaygSurface.IMAGE, imageUnits: 1 };
      await settle(await holdOf(input(userId, image)), { imageUnits: 1 });
      const inFlight = await holdOf(input(userId, image));

      await credits(true);
      try {
        await settle(inFlight, { imageUnits: 1 });
        await expect(spent(userId)).resolves.toBe(80_000n);
        await expect(ledgerOf(stack, userId)).resolves.toMatchObject({ reserved: 0n });

        const paid = await holdOf(input(userId, image));
        await settle(paid, { imageUnits: 1 });

        await expect(spent(userId)).resolves.toBe(80_000n);

        const rows = await stack.prisma.orm.public.CreditLedgerEntry.where({
          userId,
          kind: 'CONSUMPTION',
        }).all();
        expect(rows).toHaveLength(1);
        // Only the last call is debited (the plan grant first, as any credit call), at the price plus margin.
        const debit = -(
          (rows[0]?.grantDeltaMicroUsd ?? 0n) + (rows[0]?.purchasedDeltaMicroUsd ?? 0n)
        );
        expect(debit).toBeGreaterThanOrEqual(40_000n);
        expect(debit).toBeLessThan(80_000n);
      } finally {
        await credits(false);
      }
    });
  });
});
