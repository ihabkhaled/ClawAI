// Proof for switching `payg.credit.enabled` ON (owner decision 2026-12-25). The REAL PaygMeter client talks HTTP to the
// REAL internal credit controller, service-token guard, validation pipe and exception filter, on the REAL reservation
// manager, wallet, ledger, grant, allowance, late-settle and price/policy clients, on a REAL PostgreSQL and Redis.
// Faked: routing-service (prices) and connector-service (which providers are billed) as two local HTTP stubs, and the
// event bus. No vendor is ever called. Made-up users only.
// Opt-in: PAYG_PROOF_PG_URL (an empty database with `prisma db migrate` applied) and PAYG_PROOF_REDIS_URL, both
// throwaway: the Redis is flushed. Without them the file is skipped.
import { randomUUID } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { PaygMeter, type PaygReserveInput } from '@claw/shared-entitlements';
import { BillingErrorCode, ModelCostClass, PaygSurface } from '@claw/shared-types';
import { requireRow } from '@claw/shared-utilities';
import type { INestApplication } from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it, type Mock, vi } from 'vitest';

import { GlobalExceptionFilter } from '../../../../app/filters/global-exception.filter';
import { AbuseSignalService } from '../../../abuse-defense/services/abuse-signal.service';
import { RedisService } from '../../../../infrastructure/redis/redis.service';
import { AuthRepository } from '../../../auth/repositories/auth.repository';
import {
  assignPlan,
  createUser,
  DOLLAR,
  emptyWallet,
  ledgerOf,
  type MoneyStack,
  openStack,
  topUp,
} from '../../../deep-research-allowance/__tests__/deep-research-money.harness';
import { PlansRepository } from '../../../plans/repositories/plans.repository';
import { QuotaService } from '../../../quota/services/quota.service';
import { WeightedUsageRepository } from '../../../quota/repositories/weighted-usage.repository';
import { SystemSettingRepository } from '../../../system-settings/repositories/system-setting.repository';
import { SystemSettingService } from '../../../system-settings/services/system-setting.service';
import { ConnectorPolicyClient } from '../../clients/connector-policy.client';
import { ModelRateClient } from '../../clients/model-rate.client';
import { CreditInternalController } from '../../controllers/credit-internal.controller';
import { CreditFreeAllowanceRepository } from '../../repositories/credit-free-allowance.repository';
import { CreditLateSettleRepository } from '../../repositories/credit-late-settle.repository';
import { CreditLedgerRepository } from '../../repositories/credit-ledger.repository';
import { CreditAccountService } from '../../services/credit-account.service';
import { CreditBillingModeService } from '../../services/credit-billing-mode.service';
import { CreditDebitLookupService } from '../../services/credit-debit-lookup.service';
import { CreditFreeAllowanceService } from '../../services/credit-free-allowance.service';
import { CreditJobRefundService } from '../../services/credit-job-refund.service';
import { CreditLateSettleService } from '../../services/credit-late-settle.service';
import { CreditMediaQuoteService } from '../../services/credit-media-quote.service';
import { CreditPackageService } from '../../services/credit-package.service';
import { CreditPlanCeilingService } from '../../services/credit-plan-ceiling.service';
import { CreditPlatformCostService } from '../../services/credit-platform-cost.service';
import { CreditStartGateService } from '../../services/credit-start-gate.service';
import { PlanCallLimitService } from '../../services/plan-call-limit.service';
import { CreditReservationManager } from '../credit-reservation.manager';

const TOKEN = 'proof-inter-service-token-0123456789abcdef';
const urls = vi.hoisted(() => ({ routing: '', connector: '' }));

vi.mock('../../../../app/config/app.config', () => ({
  AppConfig: {
    get: () => ({
      INTER_SERVICE_AUTH_TOKEN: 'proof-inter-service-token-0123456789abcdef',
      ROUTING_SERVICE_URL: urls.routing,
      CONNECTOR_SERVICE_URL: urls.connector,
      NODE_ENV: 'test',
    }),
  },
}));

const PG = process.env['PAYG_PROOF_PG_URL'];
const REDIS = process.env['PAYG_PROOF_REDIS_URL'];
const SWITCH = 'payg.credit.enabled';
const PILOTS = 'payg.credit.pilot_user_ids';

// micro-USD. The video figure is the Omni 720p seed price; the others are shaped like the seed, not read from it.
const price = (over: Record<string, number>): Record<string, unknown> => ({
  version: 1,
  currency: 'USD',
  inputPerMillionMicroUsd: 0,
  outputPerMillionMicroUsd: 0,
  cachedInputPerMillionMicroUsd: null,
  cacheWritePerMillionMicroUsd: null,
  reasoningPerMillionMicroUsd: null,
  imagePerUnitMicroUsd: null,
  audioPerUnitMicroUsd: null,
  videoPerUnitMicroUsd: null,
  toolCallPerUnitMicroUsd: null,
  searchCallPerUnitMicroUsd: null,
  costClass: ModelCostClass.STANDARD,
  isAdminOverride: false,
  effectiveFrom: '2026-12-01T00:00:00.000Z',
  lastVerifiedAt: null,
  source: 'PROOF',
  isPriced: true,
  localComputeOwnership: null,
  ...over,
});
const PRICES: Record<string, Record<string, unknown>> = {
  text: price({
    inputPerMillionMicroUsd: 1_000_000,
    outputPerMillionMicroUsd: 10_000_000,
    searchCallPerUnitMicroUsd: 10_000,
  }),
  // At the Free plan's output price limit ($5 per million), which `text` is above.
  mini: price({ inputPerMillionMicroUsd: 1_000_000, outputPerMillionMicroUsd: 4_000_000 }),
  film: price({ videoPerUnitMicroUsd: 69_504 }),
  picture: price({ imagePerUnitMicroUsd: 40_000 }),
  voice: price({ ttsPerCharacterMicroUsd: 15 }),
  music: price({ imagePerUnitMicroUsd: 100_000 }),
  'ollama-cloud': price({
    inputPerMillionMicroUsd: 1_000_000,
    outputPerMillionMicroUsd: 10_000_000,
  }),
};

type Kind = {
  name: string;
  provider: string;
  model: string;
  surface: PaygSurface;
  reserve: Partial<PaygReserveInput>;
  usage: [prompt: number, completion: number];
  calls: Record<string, number>;
  charge: bigint;
};
const TEXT: Kind = {
  name: 'text call (1,000 in, 2,000 out)',
  provider: 'ANTHROPIC',
  model: 'text',
  surface: PaygSurface.CHAT,
  reserve: { promptTokens: 1_000, requestedMaxOutputTokens: 2_000 },
  usage: [1_000, 2_000],
  calls: {},
  charge: 21_000n,
};
const media = (
  over: Omit<Kind, 'reserve' | 'usage' | 'calls'> & { units: Record<string, number> },
): Kind => ({
  ...over,
  reserve: { promptTokens: 0, requestedMaxOutputTokens: 1, ...over.units },
  usage: [0, 0],
  calls: over.units,
});
const MEDIA: readonly Kind[] = [
  // ceil(3 x 69,504 x 1.2) = 250,215
  media({
    name: '3 s filmed clip +20%',
    provider: 'GEMINI',
    model: 'film',
    surface: PaygSurface.VIDEO,
    units: { videoSeconds: 3 },
    charge: 250_215n,
  }),
  media({
    name: 'picture +20%',
    provider: 'OPENAI',
    model: 'picture',
    surface: PaygSurface.IMAGE,
    units: { imageUnits: 1 },
    charge: 48_000n,
  }),
  media({
    name: 'voice, 1,000 characters, no margin',
    provider: 'GROK',
    model: 'voice',
    surface: PaygSurface.TTS,
    units: { ttsCharacters: 1_000 },
    charge: 15_000n,
  }),
  media({
    name: 'one song +20%',
    provider: 'GEMINI',
    model: 'music',
    surface: PaygSurface.TTS,
    units: { imageUnits: 1 },
    charge: 120_000n,
  }),
];
const SEARCH: Kind = {
  ...TEXT,
  name: 'vendor search (2 searches, short answer)',
  reserve: { promptTokens: 1_000, requestedMaxOutputTokens: 4_000 },
  usage: [1_000, 500],
  calls: { searchCalls: 2 },
  charge: 26_000n,
};
// Cheap enough for the Free plan's free requests.
const MINI: Kind = { ...TEXT, model: 'mini' };
const ALL: readonly Kind[] = [TEXT, ...MEDIA, SEARCH];

describe.skipIf(!PG || !REDIS)('switching payg.credit.enabled on: proof on real databases', () => {
  let stack: MoneyStack;
  let app: INestApplication;
  let authUrl: string;
  let settings: SystemSettingService;
  let manager: CreditReservationManager;
  let usage: WeightedUsageRepository;
  let meter: PaygMeter;
  const stubs: Server[] = [];
  /** Runs once, right after the next wallet read on the reservation path. */
  let afterWalletRead: (() => Promise<void>) | null = null;

  const stub = async (reply: (url: string) => unknown): Promise<string> => {
    const server = createServer((req, res) => {
      const body = reply(req.url ?? '');
      res.writeHead(body === null ? 404 : 200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(body ?? {}));
    });
    stubs.push(server);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    return `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;
  };

  const meterWith = (exempt?: readonly string[]): PaygMeter =>
    new PaygMeter({
      authServiceUrl: authUrl,
      interServiceToken: TOKEN,
      ...(exempt ? { exemptProviders: exempt } : {}),
    });

  beforeAll(async () => {
    urls.routing = await stub((url) => {
      const [provider, model] = url.split('/').slice(-2).map(decodeURIComponent);
      const rate = PRICES[model ?? ''];
      return rate ? { provider, model, ...rate } : null;
    });
    urls.connector = await stub(() => ({
      providers: { ANTHROPIC: true, GEMINI: true, OPENAI: true, GROK: true, DEEPSEEK: false },
    }));
    stack = await openStack({ pg: PG ?? '', redis: REDIS ?? '', owned: [] });
    const p = stack.prisma as never;
    const redis = new RedisService(stack.redis);
    settings = new SystemSettingService(new SystemSettingRepository(p));
    usage = new WeightedUsageRepository(p);
    const users = new AuthRepository(p);
    const plans = new PlansRepository(p);
    const ledger = new CreditLedgerRepository(p);
    const tunables = { get: (s: { default: number }) => s.default } as never;
    const grants = {
      ensureCurrentPeriod: async (userId: string) => {
        const balances = await stack.grants.ensureCurrentPeriod(userId);
        const hook = afterWalletRead;
        afterWalletRead = null;
        await hook?.();
        return balances;
      },
    } as never;
    const ceiling = new CreditPlanCeilingService(
      plans,
      new QuotaService(redis, {} as never, usage, {} as never),
      new SystemSettingService(new SystemSettingRepository(p)),
    );
    manager = new CreditReservationManager(
      redis,
      stack.wallets,
      grants,
      new ModelRateClient(redis),
      new ConnectorPolicyClient(redis),
      settings,
      usage,
      users,
      { publishBalanceState: async () => Promise.resolve() } as never,
      ledger,
      new CreditFreeAllowanceService(plans, new CreditFreeAllowanceRepository(p), tunables),
      new CreditBillingModeService(users, plans),
      {
        settleForReservation: async () => Promise.resolve(),
        spendCeilingMicroUsd: async () => Promise.resolve(undefined),
      } as never,
      new PlanCallLimitService(plans),
      tunables,
      new CreditLateSettleService(new CreditLateSettleRepository(p), usage, ledger, stack.wallets),
      ceiling,
    );
    const moduleRef = await Test.createTestingModule({
      controllers: [CreditInternalController],
      providers: [
        { provide: CreditReservationManager, useValue: manager },
        {
          provide: CreditPlatformCostService,
          useValue: new CreditPlatformCostService(usage, users),
        },
        {
          provide: CreditStartGateService,
          useValue: new CreditStartGateService(ceiling, stack.grants, settings, users),
        },
        { provide: CreditAccountService, useValue: {} },
        { provide: CreditPackageService, useValue: {} },
        { provide: CreditDebitLookupService, useValue: {} },
        { provide: CreditJobRefundService, useValue: {} },
        { provide: CreditMediaQuoteService, useValue: {} },
        { provide: AbuseSignalService, useValue: { record: async () => Promise.resolve() } },
        { provide: APP_FILTER, useClass: GlobalExceptionFilter },
      ],
    }).compile();
    app = moduleRef.createNestApplication({ logger: false });
    app.setGlobalPrefix('api/v1');
    await app.listen(0, '127.0.0.1');
    authUrl = await app.getUrl();
  }, 300_000);

  afterAll(async () => {
    await app?.close();
    await stack?.stop();
    for (const server of stubs) server.close();
  });

  /** The admin's own write path: no cache is cleared by the test. */
  const credits = async (on: boolean): Promise<void> => {
    await settings.set(SWITCH, on ? 'true' : 'false');
  };

  beforeEach(async () => {
    afterWalletRead = null;
    vi.restoreAllMocks();
    meter = meterWith();
    await settings.set(PILOTS, '');
    await credits(true);
  });

  const userOn = async (plan: string, admin = false): Promise<string> => {
    const userId = await createUser(stack, { admin });
    await assignPlan(stack, userId, plan);
    return userId;
  };
  const request = (
    userId: string,
    kind: Kind,
    over: Partial<PaygReserveInput> = {},
  ): PaygReserveInput => ({
    userId,
    requestId: randomUUID(),
    provider: kind.provider,
    model: kind.model,
    surface: kind.surface,
    promptTokens: 0,
    requestedMaxOutputTokens: 1,
    ...kind.reserve,
    ...over,
  });
  const usageOf = (kind: Kind) => ({
    promptTokens: kind.usage[0],
    completionTokens: kind.usage[1],
    cachedPromptTokens: 0,
    reasoningTokens: 0,
  });
  const run = async (userId: string, kind: Kind, with_: PaygMeter = meter) => {
    const hold = await with_.reserve(request(userId, kind));
    await with_.finalize(hold, usageOf(kind), kind.calls);
    return hold;
  };
  const debits = async (userId: string) =>
    stack.prisma.orm.public.CreditLedgerEntry.where({ userId, kind: 'CONSUMPTION' }).all();
  const charged = async (userId: string): Promise<bigint> =>
    (await debits(userId)).reduce((sum, row) => sum - row.amountMicroUsd, 0n);
  const grantRows = async (userId: string) =>
    stack.prisma.orm.public.CreditLedgerEntry.where({ userId, kind: 'PLAN_GRANT' }).all();
  const planGrant = async (userId: string): Promise<bigint> =>
    (await stack.grants.resolvePeriodGrant(userId)).amountMicroUsd;
  const consistent = async (userId: string): Promise<void> => {
    const view = await ledgerOf(stack, userId);
    expect([view.grantSum, view.purchasedSum]).toEqual([view.wallet.grant, view.wallet.purchased]);
    expect(view.wallet.grant >= 0n && view.wallet.purchased >= 0n).toBe(true);
  };
  const codeOf = async (promise: Promise<unknown>): Promise<string> =>
    promise.then(
      () => 'ADMITTED',
      (error: { errorCode?: string; code?: string }) =>
        error.errorCode ?? error.code ?? String(error),
    );

  describe('switch off, then on without a restart', () => {
    it('charges nothing while off and charges the very next call once on', async () => {
      await credits(false);
      const userId = await userOn('pro');
      const off = await run(userId, TEXT);
      expect(off.metered).toBe(false);
      await expect(debits(userId)).resolves.toHaveLength(0);

      await credits(true);
      await run(userId, TEXT);
      await expect(charged(userId)).resolves.toBe(TEXT.charge);
    });

    it('treats a missing row (production today) as off', async () => {
      await stack.prisma.orm.public.SystemSetting.where({ key: SWITCH }).deleteAndCount();
      (Reflect.get(settings, 'cache') as Map<string, unknown>).clear();
      const userId = await userOn('starter');
      expect((await run(userId, TEXT)).metered).toBe(false);
    });
  });

  describe.each(['starter', 'pro'])('%s plan, switch on', (plan) => {
    it.each(ALL)('debits a $name exactly once, to the micro-dollar', async (kind) => {
      const userId = await userOn(plan);
      const hold = await run(userId, kind);
      expect(hold.metered).toBe(true);
      await expect(debits(userId)).resolves.toHaveLength(1);
      await expect(charged(userId)).resolves.toBe(kind.charge);
      await expect(ledgerOf(stack, userId)).resolves.toMatchObject({ reserved: 0n });
      await consistent(userId);
    });

    it.each(ALL)('gives the whole hold back when a $name fails', async (kind) => {
      const userId = await userOn(plan);
      const hold = await meter.reserve(request(userId, kind));
      await meter.release(hold, 'PROVIDER_ERROR');
      await meter.release(hold, 'PROVIDER_ERROR');
      await meter.finalize(hold, usageOf(kind), kind.calls);
      const view = await ledgerOf(stack, userId);
      expect([view.reserved, view.drawn]).toEqual([0n, 0n]);
      expect(view.wallet.grant).toBe(await planGrant(userId));
      await consistent(userId);
    });
  });

  describe('Free plan, switch on', () => {
    it('grants no credit and answers a text call on the free fallback, with no debit', async () => {
      const userId = await userOn('free');
      const hold = await run(userId, MINI);
      expect(hold.freeAllowance).toBe(true);
      await expect(debits(userId)).resolves.toHaveLength(0);
      await expect(planGrant(userId)).resolves.toBe(0n);
    });

    it('refuses a model above the free price limit with its own code', async () => {
      const userId = await userOn('free');
      await expect(codeOf(meter.reserve(request(userId, TEXT)))).resolves.toBe(
        BillingErrorCode.PAYG_MODEL_NOT_IN_FREE_ALLOWANCE,
      );
    });

    it.each(MEDIA)('refuses a $name without bought credit', async (kind) => {
      const userId = await userOn('free');
      await expect(meter.reserve(request(userId, kind))).rejects.toMatchObject({
        errorCode: BillingErrorCode.PAYG_CREDIT_EXHAUSTED,
      });
    });

    it.each(ALL)('debits bought credit once for a $name', async (kind) => {
      const userId = await userOn('free');
      await topUp(stack, userId, 5n * DOLLAR);
      await run(userId, kind);
      await expect(charged(userId)).resolves.toBe(kind.charge);
      await consistent(userId);
    });

    it('stops at the plan number of free requests with its own code', async () => {
      const userId = await userOn('free');
      const free = requireRow(
        await stack.prisma.orm.public.Plan.where({ slug: 'free' }).first(),
        'Plan',
      );
      const limit = free.creditConnectorFreeRequestsPerMonth ?? 0;
      for (let i = 0; i < limit; i += 1) await run(userId, MINI);
      await expect(meter.reserve(request(userId, MINI))).rejects.toMatchObject({
        errorCode: BillingErrorCode.PAYG_FREE_ALLOWANCE_EXHAUSTED,
      });
    });
  });

  describe('administrator, switch on', () => {
    it.each(ALL)('is never held or debited for a $name', async (kind) => {
      const userId = await userOn('pro', true);
      const hold = await run(userId, kind);
      expect([hold.metered, hold.reason]).toEqual([false, 'ADMIN_BYPASS']);
      await expect(ledgerOf(stack, userId)).resolves.toMatchObject({ entries: 0 });
    });
  });

  describe('empty credit', () => {
    it.each(ALL)('refuses a $name on a paid plan with PAYG_CREDIT_EXHAUSTED', async (kind) => {
      const userId = await userOn('starter');
      await emptyWallet(stack, userId);
      await expect(codeOf(meter.reserve(request(userId, kind)))).resolves.toBe(
        BillingErrorCode.PAYG_CREDIT_EXHAUSTED,
      );
      await expect(debits(userId)).resolves.toHaveLength(0);
    });
  });

  describe('two calls at the same time', () => {
    const DOLLAR_TEXT: Kind = {
      ...TEXT,
      reserve: { promptTokens: 0, requestedMaxOutputTokens: 100_000 },
      usage: [0, 100_000],
    };

    it.each([DOLLAR_TEXT, MEDIA[0] as Kind])(
      'cannot hold the same dollar twice ($name)',
      async (kind) => {
        const userId = await userOn('starter');
        await emptyWallet(stack, userId);
        await topUp(stack, userId, DOLLAR);
        const outcomes = await Promise.allSettled(
          Array.from({ length: 10 }, async () => meter.reserve(request(userId, kind))),
        );
        const holds = outcomes.flatMap((o) => (o.status === 'fulfilled' ? [o.value] : []));
        expect(holds.reduce((sum, h) => sum + h.heldMicroUsd, 0)).toBeLessThanOrEqual(1_000_000);
        for (const hold of holds) await meter.finalize(hold, usageOf(kind), kind.calls);
        await expect(charged(userId)).resolves.toBeLessThanOrEqual(DOLLAR);
        await consistent(userId);
      },
    );

    it('cannot spend a dollar that another call settled between its wallet read and its hold', async () => {
      const userId = await userOn('starter');
      await emptyWallet(stack, userId);
      await topUp(stack, userId, DOLLAR);
      // The other call is taken AND settled after this one has read the wallet with nothing held.
      afterWalletRead = async () => {
        await run(userId, DOLLAR_TEXT);
      };
      const second = await codeOf(meter.reserve(request(userId, DOLLAR_TEXT)));
      expect(second).toBe(BillingErrorCode.PAYG_CREDIT_EXHAUSTED);
      await consistent(userId);
      await expect(ledgerOf(stack, userId)).resolves.toMatchObject({ reserved: 0n });
    });

    const overdrawnReserve = async (userId: string): Promise<string> => {
      afterWalletRead = async () => {
        await run(userId, DOLLAR_TEXT);
      };
      const body = { ...request(userId, DOLLAR_TEXT), workflow: null, cachedPromptTokens: 0 };
      return codeOf(manager.reserve(body as never));
    };

    it('leaves the hold to the sweeper when the process dies before the undo', async () => {
      const userId = await userOn('starter');
      await emptyWallet(stack, userId);
      await topUp(stack, userId, DOLLAR);
      const undo = vi
        .spyOn(stack.wallets, 'applyRelease')
        .mockRejectedValueOnce(new Error('database away'));
      await expect(overdrawnReserve(userId)).resolves.toContain('database away');
      undo.mockRestore();
      const open = (await rowsOf(userId)).find((row) => row.state === 'RESERVED');
      await manager.release(open?.reservationId ?? '', 'TIMEOUT');
      await manager.release(open?.reservationId ?? '', 'TIMEOUT');
      await expect(ledgerOf(stack, userId)).resolves.toMatchObject({ reserved: 0n });
      await expect(charged(userId)).resolves.toBe(DOLLAR);
      await expect(stack.redis.get(`quota:credit:purchased:${userId}`)).resolves.toBe('0');
      await consistent(userId);
    });

    it('takes no money when Redis fails before the hold, and keeps the wallet right when it fails after the undo', async () => {
      const userId = await userOn('starter');
      await emptyWallet(stack, userId);
      await topUp(stack, userId, DOLLAR);
      const before = vi.spyOn(stack.redis, 'eval').mockRejectedValueOnce(new Error('redis away'));
      await expect(codeOf(meter.reserve(request(userId, TEXT)))).resolves.toBe(
        BillingErrorCode.PAYG_PRICING_UNAVAILABLE,
      );
      before.mockRestore();
      await expect(rowsOf(userId)).resolves.toEqual([]);
      // Counters: the other call's hold and settle, this hold, then the undo, which fails.
      const real = stack.redis.eval.bind(stack.redis) as (...args: unknown[]) => Promise<unknown>;
      let calls = 0;
      const undo = vi.spyOn(stack.redis, 'eval') as unknown as Mock;
      undo.mockImplementation(async (...args: unknown[]) => {
        calls += 1;
        if (calls === 4) throw new Error('redis away');
        return real(...args);
      });
      await expect(overdrawnReserve(userId)).resolves.toContain('redis away');
      undo.mockRestore();
      await expect(ledgerOf(stack, userId)).resolves.toMatchObject({ reserved: 0n });
      await consistent(userId);
    });

    it('never charges more than was bought when sixty mixed calls race', async () => {
      const userId = await userOn('starter');
      await emptyWallet(stack, userId);
      await topUp(stack, userId, DOLLAR);
      await Promise.all(
        Array.from({ length: 60 }, async (_, index) => {
          const kind = index % 3 === 0 ? DOLLAR_TEXT : TEXT;
          const hold = await meter.reserve(request(userId, kind)).catch(() => null);
          if (hold === null) return;
          await (index % 5 === 0
            ? meter.release(hold, 'PROVIDER_ERROR')
            : meter.finalize(hold, usageOf(kind), kind.calls));
        }),
      );
      await expect(charged(userId)).resolves.toBeLessThanOrEqual(DOLLAR);
      await expect(ledgerOf(stack, userId)).resolves.toMatchObject({ reserved: 0n });
      await expect(stack.redis.get(`quota:credit:purchased:${userId}`)).resolves.toBe('0');
      await consistent(userId);
    });

    it('still charges a call whose retry reused a hold that was then undone', async () => {
      const userId = await userOn('pro');
      const hold = await meter.reserve(request(userId, TEXT));
      await manager.release(hold.reservationId ?? '', 'OVERDRAWN');
      await meter.finalize(hold, usageOf(TEXT));
      await meter.finalize(hold, usageOf(TEXT));
      await expect(charged(userId)).resolves.toBe(TEXT.charge);
      await consistent(userId);
    });
  });

  describe('a repeated settle', () => {
    it.each(ALL)('does not charge a $name twice, one after another or together', async (kind) => {
      const userId = await userOn('pro');
      const hold = await run(userId, kind);
      await Promise.all(
        Array.from({ length: 5 }, async () => meter.finalize(hold, usageOf(kind), kind.calls)),
      );
      await expect(debits(userId)).resolves.toHaveLength(1);
      await expect(charged(userId)).resolves.toBe(kind.charge);
      await consistent(userId);
    });

    it('takes one hold for a repeated reserve of the same request', async () => {
      const userId = await userOn('pro');
      const body = request(userId, TEXT);
      const a = await meter.reserve(body);
      const b = await meter.reserve(body);
      expect(b.reservationId).toBe(a.reservationId);
      await expect(ledgerOf(stack, userId)).resolves.toMatchObject({ reserved: 21_000n });
    });

    it('charges a charge-once id once across a redo, and again only if the first hold was released', async () => {
      const userId = await userOn('pro');
      const body = request(userId, TEXT, { oncePerRequestId: true });
      await meter.release(await meter.reserve(body), 'PROVIDER_ERROR');
      const paid = await meter.reserve(body);
      expect(paid.metered).toBe(true);
      await meter.finalize(paid, usageOf(TEXT));
      const redo = await meter.reserve(body);
      expect(redo).toMatchObject({ metered: false, reason: 'ALREADY_CHARGED' });
      await meter.finalize(redo, usageOf(TEXT));
      await expect(charged(userId)).resolves.toBe(TEXT.charge);
      await consistent(userId);

      // A hold the sweeper gave back and a late settle then charged counts as paid too.
      const late = request(userId, TEXT, { oncePerRequestId: true });
      const swept = await meter.reserve(late);
      await manager.release(swept.reservationId ?? '', 'TIMEOUT');
      await meter.finalize(swept, usageOf(TEXT));
      await expect(meter.reserve(late)).resolves.toMatchObject({ reason: 'ALREADY_CHARGED' });
      await expect(charged(userId)).resolves.toBe(TEXT.charge * 2n);
    });

    it('books a settle once when it arrives after the sweeper gave the hold back', async () => {
      const userId = await userOn('pro');
      const hold = await meter.reserve(request(userId, TEXT));
      await manager.release(hold.reservationId ?? '', 'TIMEOUT');
      await Promise.all([meter.finalize(hold, usageOf(TEXT)), meter.finalize(hold, usageOf(TEXT))]);
      await meter.finalize(hold, usageOf(TEXT));
      await expect(charged(userId)).resolves.toBe(TEXT.charge);
      await consistent(userId);
    });
  });

  /** The raw internal route, as a service calls it. */
  const post = async (
    path: string,
    body: unknown,
  ): Promise<{ status: number; body: Record<string, unknown> }> => {
    const response = await fetch(`${authUrl}/api/v1/internal/credit/${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Service ${TOKEN}` },
      body: JSON.stringify(body),
    });
    const text = await response.text();
    return {
      status: response.status,
      body: text === '' ? {} : (JSON.parse(text) as Record<string, unknown>),
    };
  };

  describe('vendor search fee on a full-length answer', () => {
    it('holds the tool cost and debits tokens AND both searches', async () => {
      const userId = await userOn('pro');
      const reply = await post('reserve', {
        ...request(userId, TEXT),
        cachedPromptTokens: 0,
        toolCostMicroUsd: 20_000,
      });
      expect(reply.body).toMatchObject({ heldMicroUsd: 41_000, maxOutputTokens: 2_000 });
      await meter.finalize(reply.body as never, usageOf(TEXT), { searchCalls: 2 });
      await expect(charged(userId)).resolves.toBe(41_000n);
      await consistent(userId);
    });

    it('adds a tool cost reported only at settlement, never past the hold', async () => {
      const userId = await userOn('pro');
      const reply = await post('reserve', {
        ...request(userId, TEXT),
        cachedPromptTokens: 0,
        toolCostMicroUsd: 5_000,
      });
      const [promptTokens, completionTokens] = TEXT.usage;
      await post('finalize', {
        reservationId: reply.body['reservationId'],
        usage: { promptTokens, completionTokens, cachedPromptTokens: 0, reasoningTokens: 0 },
        toolCostMicroUsd: 9_000,
      });
      await expect(charged(userId)).resolves.toBe(26_000n);
    });

    it('does not add the fee again when the hold already stands in for an unknown price', async () => {
      const userId = await userOn('pro');
      const reply = await post('reserve', {
        ...request(userId, TEXT),
        cachedPromptTokens: 0,
        toolCostMicroUsd: 20_000,
      });
      const known = PRICES['text'] as Record<string, unknown>;
      await stack.redis.flushall();
      delete PRICES['text'];
      try {
        await post('finalize', {
          reservationId: reply.body['reservationId'],
          usage: {
            promptTokens: 1_000,
            completionTokens: 2_000,
            cachedPromptTokens: 0,
            reasoningTokens: 0,
          },
          toolCostMicroUsd: 20_000,
        });
      } finally {
        PRICES['text'] = known;
        await stack.redis.flushall();
      }
      await expect(charged(userId)).resolves.toBe(41_000n);
      await expect(rowsOf(userId)).resolves.toMatchObject([{ actualCostMicroUsd: 41_000n }]);
    });

    it('records a platform-paid fee once, with the price known or not', async () => {
      await credits(false);
      const film = MEDIA[0] as Kind;
      const known = PRICES['film'] as Record<string, unknown>;
      for (const priced of [true, false]) {
        const userId = await userOn('pro');
        const reply = await post('reserve', {
          ...request(userId, film),
          cachedPromptTokens: 0,
          toolCostMicroUsd: 20_000,
        });
        if (!priced) {
          await stack.redis.flushall();
          delete PRICES['film'];
        }
        try {
          await post('finalize', {
            reservationId: reply.body['reservationId'],
            usage: {
              promptTokens: 0,
              completionTokens: 0,
              cachedPromptTokens: 0,
              reasoningTokens: 0,
            },
            ...film.calls,
            toolCostMicroUsd: 20_000,
          });
        } finally {
          PRICES['film'] = known;
        }
        await expect(rowsOf(userId)).resolves.toMatchObject([{ actualCostMicroUsd: 228_512n }]);
        await expect(debits(userId)).resolves.toEqual([]);
      }
      await stack.redis.flushall();
    });
  });

  const DAY = 86_400_000;
  const monthStart = (back: number): Date => {
    const now = new Date();
    return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - back, 1));
  };
  const platformCost = (userId: string, over: Record<string, unknown> = {}) => ({
    userId,
    requestId: randomUUID(),
    provider: 'DEEPSEEK',
    model: 'text',
    surface: PaygSurface.TRANSCRIPTION,
    costMicroUsd: 7_000,
    occurredAt: new Date().toISOString(),
    ...over,
  });
  const rowsOf = async (userId: string) =>
    stack.prisma.orm.public.WeightedUsageRecord.where({ userId }).all();
  const ceilingOfPro = async (): Promise<bigint> =>
    requireRow(await await stack.prisma.orm.public.Plan.where({ slug: 'pro' }).first(), 'Plan')
      .monthlyProviderCostCeilingMicroUsd ?? 0n;
  const spend = async (userId: string, costMicroUsd: bigint): Promise<void> => {
    const reply = await post(
      'platform-cost',
      platformCost(userId, { costMicroUsd: Number(costMicroUsd) }),
    );
    expect(reply.status).toBe(200);
  };

  describe('platform cost record', () => {
    it('writes one row per request id, however many times and at once, and debits nothing', async () => {
      const userId = await userOn('pro');
      const body = platformCost(userId);
      const replies = await Promise.all(
        Array.from({ length: 8 }, async () => post('platform-cost', body)),
      );
      expect(replies.filter((r) => r.body['recorded'] === true)).toHaveLength(1);
      await expect(rowsOf(userId)).resolves.toMatchObject([
        { isPayg: false, state: 'FINALIZED', actualCostMicroUsd: 7_000n },
      ]);
      await expect(debits(userId)).resolves.toEqual([]);
    });

    it('answers 409 when a known request id comes back with another amount or another user', async () => {
      const userId = await userOn('pro');
      const body = platformCost(userId);
      await expect(post('platform-cost', body)).resolves.toMatchObject({ status: 200 });
      for (const change of [{ costMicroUsd: 9_000 }, { userId: await userOn('pro') }]) {
        await expect(post('platform-cost', { ...body, ...change })).resolves.toMatchObject({
          status: 409,
          body: { errorCode: 'PLATFORM_COST_CONFLICT' },
        });
      }
      await expect(rowsOf(userId)).resolves.toMatchObject([{ actualCostMicroUsd: 7_000n }]);
    });

    it('refuses a user that does not exist, on both routes', async () => {
      const ghost = `ghost-${randomUUID()}`;
      await expect(post('platform-cost', platformCost(ghost))).resolves.toMatchObject({
        status: 404,
      });
      await expect(post('may-start', { userId: ghost })).resolves.toMatchObject({ status: 404 });
      await expect(rowsOf(ghost)).resolves.toEqual([]);
    });

    it.each([
      ['a negative cost', { costMicroUsd: -1 }],
      ['a fraction', { costMicroUsd: 0.5 }],
      ['text', { costMicroUsd: '7000' }],
      ['more than $1,000', { costMicroUsd: 1_000_000_001 }],
      ['a time with an offset instead of Z', { occurredAt: '2026-12-25T00:00:00+02:00' }],
      ['an unknown surface', { surface: 'NOPE' }],
      ['no request id', { requestId: '' }],
    ])('refuses %s and writes nothing', async (_name, change) => {
      const userId = await userOn('pro');
      await expect(post('platform-cost', platformCost(userId, change))).resolves.toMatchObject({
        status: 400,
        body: { errorCode: 'VALIDATION_FAILED' },
      });
      await expect(rowsOf(userId)).resolves.toEqual([]);
    });

    it('books the month it happened and refuses anything older than last month', async () => {
      const userId = await userOn('pro');
      const last = new Date(monthStart(1).getTime() + DAY);
      const old = new Date(monthStart(1).getTime() - DAY);
      const ahead = new Date(monthStart(-1).getTime() + DAY);
      await post('platform-cost', platformCost(userId, { occurredAt: last.toISOString() }));
      for (const when of [old, ahead]) {
        const reply = await post(
          'platform-cost',
          platformCost(userId, { occurredAt: when.toISOString() }),
        );
        expect(reply.status).toBe(400);
      }
      await expect(rowsOf(userId)).resolves.toMatchObject([
        { monthKey: last.toISOString().slice(0, 7) },
      ]);
    });

    it('is never refused for the money limit, and is refused without the service token', async () => {
      const userId = await userOn('pro');
      await spend(userId, await ceilingOfPro());
      await spend(userId, 1_000n);
      const bare = await fetch(`${authUrl}/api/v1/internal/credit/platform-cost`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(platformCost(userId)),
      });
      expect(bare.status).toBe(401);
      await expect(rowsOf(userId)).resolves.toHaveLength(2);
    });
  });

  describe('may this user start', () => {
    const ask = async (userId: string, expectedCostMicroUsd?: number) =>
      post('may-start', {
        userId,
        ...(expectedCostMicroUsd === undefined ? {} : { expectedCostMicroUsd }),
      });

    it('goes on under the limit and stops at it with the limit code', async () => {
      const userId = await userOn('pro');
      const ceiling = await ceilingOfPro();
      await expect(ask(userId)).resolves.toMatchObject({ status: 204 });
      await spend(userId, ceiling - 1_000n);
      await expect(ask(userId, 1_000)).resolves.toMatchObject({ status: 204 });
      // A guess above what is left never refuses a user who still has room: the guess may be wrong.
      await expect(ask(userId, 900_000_000)).resolves.toMatchObject({ status: 204 });
      await spend(userId, 1_000n);
      const refused = await ask(userId);
      expect(refused.status).toBe(402);
      expect(JSON.stringify(refused.body)).toContain(
        BillingErrorCode.PROVIDER_COST_BUDGET_EXCEEDED,
      );
    });

    it('counts bought credit only while credit is charged, and only when it covers the cost', async () => {
      const userId = await userOn('pro');
      await topUp(stack, userId, DOLLAR);
      await spend(userId, await ceilingOfPro());
      await expect(ask(userId, 500_000)).resolves.toMatchObject({ status: 204 });
      await expect(ask(userId, 2_000_000)).resolves.toMatchObject({ status: 402 });
      await credits(false);
      await expect(ask(userId, 500_000)).resolves.toMatchObject({ status: 402 });
    });

    it('lets an administrator pass whatever was spent', async () => {
      const userId = await userOn('pro', true);
      await spend(userId, 100n * DOLLAR);
      await expect(ask(userId)).resolves.toMatchObject({ status: 204 });
    });
  });

  describe('fixed-price holds and late settles keep to bought credit past the limit', () => {
    const live = (userId: string): PaygReserveInput => ({
      userId,
      requestId: randomUUID(),
      provider: 'CLAW_LIVE',
      model: 'live',
      surface: PaygSurface.LIVE_INTELLIGENCE,
      promptTokens: 0,
      requestedMaxOutputTokens: 1,
      fixedCostMicroUsd: 50_000,
    });

    it('refuses a fixed-price hold at the limit with nothing bought, only while credit is charged', async () => {
      const userId = await userOn('pro');
      await spend(userId, await ceilingOfPro());
      await expect(codeOf(meter.reserve(live(userId)))).resolves.toBe(
        BillingErrorCode.PROVIDER_COST_BUDGET_EXCEEDED,
      );
      // A Highlight or Live unit of a running job is not cut off by a release that charges nobody.
      await credits(false);
      await expect(meter.reserve(live(userId))).resolves.toMatchObject({ metered: false });
    });

    it('takes a fixed-price hold from bought credit, never the grant', async () => {
      const userId = await userOn('pro');
      await topUp(stack, userId, DOLLAR);
      await spend(userId, await ceilingOfPro());
      const hold = await meter.reserve(live(userId));
      const nothing = { promptTokens: 0, completionTokens: 0, cachedPromptTokens: 0 };
      await meter.finalize(hold, { ...nothing, reasoningTokens: 0 }, { fixedCostMicroUsd: 50_000 });
      await expect(debits(userId)).resolves.toMatchObject([
        { purchasedDeltaMicroUsd: -50_000n, grantDeltaMicroUsd: 0n },
      ]);
    });

    it('books a late settle of a swept bought-credit hold on bought credit', async () => {
      const userId = await userOn('pro');
      await topUp(stack, userId, DOLLAR);
      await spend(userId, await ceilingOfPro());
      const hold = await meter.reserve(request(userId, { ...TEXT, provider: 'DEEPSEEK' }));
      await manager.release(hold.reservationId ?? '', 'TIMEOUT');
      await meter.finalize(hold, usageOf(TEXT));
      await expect(debits(userId)).resolves.toMatchObject([
        { purchasedDeltaMicroUsd: -21_000n, grantDeltaMicroUsd: 0n },
      ]);
    });
  });

  describe('pilot users while the main switch is off', () => {
    it('charges a listed user and nobody else, and never moves the main switch', async () => {
      await credits(false);
      const pilot = await userOn('pro');
      const other = await userOn('pro');
      await settings.set(PILOTS, ` someone-else , ${pilot} `);
      await run(pilot, TEXT);
      await run(other, TEXT);
      await expect(charged(pilot)).resolves.toBe(TEXT.charge);
      await expect(debits(other)).resolves.toEqual([]);
      await expect(settings.isEnabled(SWITCH, false)).resolves.toBe(false);
      await settings.set(PILOTS, '');
      await run(pilot, TEXT);
      await expect(charged(pilot)).resolves.toBe(TEXT.charge);
    });

    it('settles the open hold of a user taken off the list at its price, once', async () => {
      await credits(false);
      const userId = await userOn('pro');
      await settings.set(PILOTS, userId);
      const kept = await meter.reserve(request(userId, TEXT));
      const failed = await meter.reserve(request(userId, TEXT));
      await settings.set(PILOTS, '');
      await meter.finalize(kept, usageOf(TEXT));
      await meter.finalize(kept, usageOf(TEXT));
      await meter.release(failed, 'PROVIDER_ERROR');
      await expect(charged(userId)).resolves.toBe(TEXT.charge);
      await expect(ledgerOf(stack, userId)).resolves.toMatchObject({ reserved: 0n });
      await consistent(userId);
    });

    it('changes nothing while the main switch is on', async () => {
      const userId = await userOn('pro');
      await settings.set(PILOTS, 'someone-else');
      await run(userId, TEXT);
      await expect(charged(userId)).resolves.toBe(TEXT.charge);
    });

    it('refuses a value that is not a list of ids', async () => {
      await expect(settings.set(PILOTS, 'a b;drop')).rejects.toMatchObject({
        code: 'SYSTEM_SETTING_VALUE_INVALID',
      });
    });
  });

  describe('past the plan monthly money limit', () => {
    const atLimit = async (bought: bigint): Promise<string> => {
      const userId = await userOn('pro');
      const plan = requireRow(
        await stack.prisma.orm.public.Plan.where({ slug: 'pro' }).first(),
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
      if (bought > 0n) await topUp(stack, userId, bought);
      return userId;
    };
    // A connector the admin does not bill in credit: paid by the platform until the limit.
    const PLATFORM_TEXT: Kind = { ...TEXT, provider: 'DEEPSEEK' };
    const OLLAMA_CLOUD: Kind = { ...TEXT, provider: 'OLLAMA', model: 'ollama-cloud' };

    it('continues on bought credit only, never on the plan grant', async () => {
      const userId = await atLimit(5n * DOLLAR);
      await run(userId, PLATFORM_TEXT);
      await expect(debits(userId)).resolves.toMatchObject([
        { purchasedDeltaMicroUsd: -21_000n, grantDeltaMicroUsd: 0n },
      ]);
    });

    it('refuses with the limit code when nothing was bought', async () => {
      const userId = await atLimit(0n);
      await expect(codeOf(meter.reserve(request(userId, PLATFORM_TEXT)))).resolves.toBe(
        BillingErrorCode.PROVIDER_COST_BUDGET_EXCEEDED,
      );
    });

    it('charges Ollama cloud, and leaves the local runtime free, once OLLAMA is not exempt in the meter', async () => {
      // The proposed half of the change that lives in PaygMeter, given here through its constructor option.
      const fixed = meterWith(['LLAMACPP', 'LOCAL']);
      const userId = await atLimit(5n * DOLLAR);
      await run(userId, OLLAMA_CLOUD, fixed);
      await expect(charged(userId)).resolves.toBe(21_000n);
      const local = await run(userId, { ...OLLAMA_CLOUD, provider: 'LOCAL' }, fixed);
      expect(local.metered).toBe(false);
      await expect(charged(userId)).resolves.toBe(21_000n);
      const broke = await atLimit(0n);
      await expect(codeOf(fixed.reserve(request(broke, OLLAMA_CLOUD)))).resolves.toBe(
        BillingErrorCode.PROVIDER_COST_BUDGET_EXCEEDED,
      );
    });
  });

  describe('the first call after the switch', () => {
    const walletOf = async (userId: string) =>
      requireRow(
        await stack.prisma.orm.public.UserCreditWallet.where({ userId }).first(),
        'UserCreditWallet',
      );

    it.each(['starter', 'pro'])(
      'grants the %s month once to a user with no wallet',
      async (plan) => {
        const userId = await userOn(plan);
        await run(userId, TEXT);
        await expect(grantRows(userId)).resolves.toHaveLength(1);
        expect((await walletOf(userId)).grantMicroUsd).toBe(
          (await planGrant(userId)) - TEXT.charge,
        );
      },
    );

    it('expires a last month grant and gives this month once', async () => {
      const userId = await userOn('pro');
      await stack.grants.ensureCurrentPeriod(userId);
      requireRow(
        await stack.prisma.orm.public.UserCreditWallet.where({ userId }).updateFirst({
          periodKey: '2026-11',
        }),
        'UserCreditWallet',
      );
      await run(userId, TEXT);
      expect((await walletOf(userId)).grantMicroUsd).toBe((await planGrant(userId)) - TEXT.charge);
      await consistent(userId);
    });

    it('rolls a spent old month once when ten calls arrive together', async () => {
      const userId = await userOn('pro');
      await stack.grants.ensureCurrentPeriod(userId);
      await emptyWallet(stack, userId);
      requireRow(
        await stack.prisma.orm.public.UserCreditWallet.where({ userId }).updateFirst({
          periodKey: '2026-11',
        }),
        'UserCreditWallet',
      );
      await Promise.all(
        Array.from({ length: 10 }, async () => meter.reserve(request(userId, TEXT))),
      );
      expect((await walletOf(userId)).grantMicroUsd).toBe(await planGrant(userId));
    });

    it('grants a wallet that exists with nothing ever granted', async () => {
      const userId = await userOn('pro');
      await stack.wallets.ensure(userId);
      await run(userId, TEXT);
      expect((await walletOf(userId)).grantMicroUsd).toBe((await planGrant(userId)) - TEXT.charge);
    });

    it('keeps the smaller grant when the user upgraded after this month was granted (by design)', async () => {
      const userId = await userOn('starter');
      await stack.grants.ensureCurrentPeriod(userId);
      const starter = (await walletOf(userId)).grantMicroUsd;
      await assignPlan(stack, userId, 'pro');
      await run(userId, TEXT);
      expect((await walletOf(userId)).grantMicroUsd).toBe(starter - TEXT.charge);
    });

    it('grants one month to a brand new user whose first ten calls arrive together', async () => {
      const userId = await userOn('pro');
      await Promise.all(
        Array.from({ length: 10 }, async () => meter.reserve(request(userId, TEXT))),
      );
      expect((await walletOf(userId)).grantMicroUsd).toBe(await planGrant(userId));
      await expect(grantRows(userId)).resolves.toHaveLength(1);
    });

    it('rolls an old month once when ten calls arrive together', async () => {
      const userId = await userOn('pro');
      await stack.grants.ensureCurrentPeriod(userId);
      requireRow(
        await stack.prisma.orm.public.UserCreditWallet.where({ userId }).updateFirst({
          periodKey: '2026-11',
        }),
        'UserCreditWallet',
      );
      await Promise.all(
        Array.from({ length: 10 }, async () => meter.reserve(request(userId, TEXT))),
      );
      expect((await walletOf(userId)).grantMicroUsd).toBe(await planGrant(userId));
    });
  });

  describe('jobs that started before the switch and settle after it', () => {
    it('never debits a text call that took no hold', async () => {
      await credits(false);
      const userId = await userOn('pro');
      const hold = await meter.reserve(request(userId, TEXT));
      await credits(true);
      await meter.finalize(hold, usageOf(TEXT));
      await expect(debits(userId)).resolves.toHaveLength(0);
    });

    it.each(MEDIA)('records the cost of a $name but debits nothing', async (kind) => {
      await credits(false);
      const userId = await userOn('pro');
      const hold = await meter.reserve(request(userId, kind));
      await credits(true);
      await meter.finalize(hold, usageOf(kind), kind.calls);
      await expect(debits(userId)).resolves.toHaveLength(0);
      const row = await usage.findByReservationId(hold.reservationId ?? '');
      expect([row?.state, row?.isPayg]).toEqual(['FINALIZED', false]);
    });

    it('never debits a Free counted call taken before the switch', async () => {
      await credits(false);
      const userId = await userOn('free');
      const hold = await meter.reserve(request(userId, TEXT));
      await credits(true);
      await meter.finalize(hold, usageOf(TEXT));
      await expect(debits(userId)).resolves.toHaveLength(0);
    });
  });

  describe('switching back off with holds open', () => {
    it('still settles one hold at its price, releases another, and takes no new one', async () => {
      const userId = await userOn('pro');
      const kept = await meter.reserve(request(userId, TEXT));
      const failed = await meter.reserve(request(userId, MEDIA[0] as Kind));
      await credits(false);
      await meter.finalize(kept, usageOf(TEXT));
      await meter.release(failed, 'PROVIDER_ERROR');
      expect((await meter.reserve(request(userId, TEXT))).metered).toBe(false);
      await expect(charged(userId)).resolves.toBe(TEXT.charge);
      await expect(ledgerOf(stack, userId)).resolves.toMatchObject({ reserved: 0n });
      await consistent(userId);
    });
  });
});
