// One web search or page read held as money once the monthly money limit is reached, run through the REAL
// reservation manager, wallet, ledger and usage rows on a REAL PostgreSQL and a REAL Redis. Opt-in:
// RESEARCH_HOLD_PG=1 starts two throwaway containers (or adopts DEEP_RESEARCH_MATRIX_PG_URL and _REDIS_URL).
import { randomUUID } from 'node:crypto';
import { RESEARCH_UNPRICED_MODEL } from '@claw/shared-constants';
import { BillingErrorCode, PaygSurface, UserRole } from '@claw/shared-types';
import { requireRow } from '@claw/shared-utilities';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { RedisService } from '../../../../infrastructure/redis/redis.service';
import { AuthRepository } from '../../../auth/repositories/auth.repository';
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
  process.env['RESEARCH_HOLD_PG'] === '1' &&
  (process.env['DEEP_RESEARCH_MATRIX_PG_URL'] !== undefined || dockerAvailable());

const PRICE = 7_000;

describe.skipIf(!ENABLED)('one search held as money on real databases', () => {
  let stack: MoneyStack;
  let urls: StackUrls;
  let manager: CreditReservationManager;
  let settings: SystemSettingService;

  const search = (userId: string, over: Partial<CreditReserveInput> = {}): CreditReserveInput => ({
    userId,
    requestId: `research:${randomUUID()}`,
    provider: 'RESEARCH',
    model: 'web-search',
    surface: PaygSurface.RESEARCH,
    workflow: null,
    promptTokens: 0,
    cachedPromptTokens: 0,
    requestedMaxOutputTokens: 1,
    fixedCostMicroUsd: PRICE,
    ...over,
  });

  const credits = async (on: boolean): Promise<void> => {
    const key = 'payg.credit.enabled';
    await stack.prisma.orm.public.SystemSetting.where({ key }).deleteAndCount();
    if (on) await stack.prisma.orm.public.SystemSetting.create({ key, value: 'true' });
    (Reflect.get(settings, 'cache') as Map<string, unknown>).clear();
  };

  const user = async (bought: bigint, atLimit = true, grant = 0n): Promise<string> => {
    const userId = await createUser(stack);
    const planId = await assignPlan(stack, userId, 'pro');
    const plan = requireRow(
      await stack.prisma.orm.public.Plan.where({ id: planId }).first(),
      'Plan',
    );
    if (atLimit) {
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
    }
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

  const refused = { code: BillingErrorCode.PROVIDER_COST_BUDGET_EXCEEDED };

  beforeAll(async () => {
    urls = await startDatabases();
    stack = await openStack(urls);
    const p = stack.prisma as never;
    const redis = new RedisService(stack.redis);
    settings = new SystemSettingService(new SystemSettingRepository(p));
    const usage = new WeightedUsageRepository(p);
    const quota = new QuotaService(redis, {} as never, usage, {} as never);
    manager = new CreditReservationManager(
      redis,
      stack.wallets,
      stack.grants,
      { findRate: async () => Promise.resolve(null) } as never,
      { getPolicy: async () => Promise.resolve({}) } as never,
      settings,
      usage,
      new AuthRepository(p),
      { publishBalanceState: async () => Promise.resolve() } as never,
      new CreditLedgerRepository(p),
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

  beforeEach(async () => {
    await credits(true);
  });

  it('holds nothing while the plan is under its limit', async () => {
    const userId = await user(1n * DOLLAR, false);
    await expect(manager.reserve(search(userId))).resolves.toMatchObject({
      metered: false,
      reason: 'NOT_PAYG',
    });
    expect((await ledgerOf(stack, userId)).reserved).toBe(0n);
  });

  it('past the limit holds bought credit and settles it once', async () => {
    const userId = await user(1n * DOLLAR, true, 4n * DOLLAR);
    const hold = await manager.reserve(search(userId));
    if (!hold.metered) throw new Error('expected a hold');
    await manager.finalize({
      reservationId: hold.reservationId,
      promptTokens: 0,
      completionTokens: 0,
      cachedPromptTokens: 0,
      reasoningTokens: 0,
      toolCalls: 0,
      searchCalls: 0,
      fixedCostMicroUsd: PRICE,
    });
    const ledger = await ledgerOf(stack, userId);
    expect(ledger.reserved).toBe(0n);
    expect(ledger.wallet.purchased).toBe(1n * DOLLAR - BigInt(PRICE));
    expect(ledger.wallet.grant).toBe(4n * DOLLAR);
  });

  it('lets only one of two searches at once through when the money covers one', async () => {
    for (let round = 0; round < 10; round += 1) {
      const userId = await user(BigInt(PRICE) + 1n);
      const outcomes = await Promise.allSettled([
        manager.reserve(search(userId)),
        manager.reserve(search(userId)),
      ]);
      expect(outcomes.filter((o) => o.status === 'fulfilled')).toHaveLength(1);
      expect((await ledgerOf(stack, userId)).reserved).toBe(BigInt(PRICE));
    }
  });

  it('holds once for a repeated request id', async () => {
    const userId = await user(1n * DOLLAR);
    const request = search(userId);
    await manager.reserve(request);
    await manager.reserve(request);
    expect((await ledgerOf(stack, userId)).reserved).toBe(BigInt(PRICE));
  });

  it('refuses past the limit when only the plan grant is left', async () => {
    const userId = await user(0n, true, 4n * DOLLAR);
    await expect(manager.reserve(search(userId))).rejects.toMatchObject(refused);
  });

  it('with charging off refuses past the limit and holds nothing under it', async () => {
    await credits(false);
    await expect(manager.reserve(search(await user(1n * DOLLAR)))).rejects.toMatchObject(refused);
    await expect(manager.reserve(search(await user(0n, false)))).resolves.toMatchObject({
      metered: false,
    });
  });

  it('lets a vendor priced 0 continue past the limit and takes nothing', async () => {
    const userId = await user(0n);
    await expect(manager.reserve(search(userId, { fixedCostMicroUsd: 0 }))).resolves.toMatchObject({
      metered: false,
    });
    expect((await ledgerOf(stack, userId)).reserved).toBe(0n);
  });

  it('stops a vendor with no stored price past the limit, also with bought credit', async () => {
    const unpriced = { model: RESEARCH_UNPRICED_MODEL, fixedCostMicroUsd: 0 };
    await expect(manager.reserve(search(await user(5n * DOLLAR), unpriced))).rejects.toMatchObject(
      refused,
    );
    await expect(manager.reserve(search(await user(0n, false), unpriced))).resolves.toMatchObject({
      metered: false,
    });
  });

  it('never holds for an administrator', async () => {
    const userId = await user(0n);
    requireRow(
      await stack.prisma.orm.public.User.where({ id: userId }).updateFirst({
        role: UserRole.ADMIN,
      }),
      'User',
    );
    await expect(manager.reserve(search(userId))).resolves.toMatchObject({
      reason: 'ADMIN_BYPASS',
    });
  });
});
