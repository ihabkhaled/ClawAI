import 'reflect-metadata';

import { PrismaPg } from '@prisma/adapter-pg';
import { PaygMeter } from '@claw/shared-entitlements';
import { ModelCostClass } from '@claw/shared-types';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import { testWorkerToken } from '../../../../common/utilities/__tests__/highlight-worker-env.helper';
import { highlightWorkerDatabaseUrl } from '../../../../common/utilities/highlight-worker-db.utility';
import { PrismaClient } from '../../../../generated/prisma';
import { FakeChatSettlement } from '../../billing/__tests__/helpers/fake-chat-settlement.helper';
import { HighlightFixedChargeManager } from '../../billing/managers/highlight-fixed-charge.manager';
import { HighlightFixedHoldManager } from '../../billing/managers/highlight-fixed-hold.manager';
import { HighlightSpendRecoveryManager } from '../../billing/managers/highlight-spend-recovery.manager';
import { HighlightSpendManager } from '../../billing/managers/highlight-spend.manager';
import { HighlightSpendRepository } from '../../billing/repositories/highlight-spend.repository';
import { HighlightChargeService } from '../../billing/services/highlight-charge.service';
import { highlightCallMaxMicroUsd } from '../../billing/utilities/highlight-call-cost.utility';
import type { HighlightPickedModelRequest } from '../../contracts/types/highlight-model.types';
import type { HighlightModelRate } from '../../contracts/types/highlight-pricing.types';
import { seedJob } from '../../engine/__tests__/support/highlight-engine-world';
import { HighlightWorkerRoleRepository } from '../../gateway/repositories/highlight-worker-role.repository';
import { HighlightWorkerRoleService } from '../../gateway/services/highlight-worker-role.service';
import { HighlightChatGenerateClient } from '../clients/highlight-chat-generate.client';
import { HighlightAbsorbedCostManager } from '../managers/highlight-absorbed-cost.manager';
import { HighlightPickSettlementManager } from '../managers/highlight-pick-settlement.manager';
import { HighlightPickedCallManager } from '../managers/highlight-picked-call.manager';
import type { HighlightPlatformPickManager } from '../managers/highlight-platform-pick.manager';
import { HighlightModelCallRepository } from '../repositories/highlight-model-call.repository';
import { HighlightPlatformBudgetRepository } from '../repositories/highlight-platform-budget.repository';
import { HighlightPlatformBudgetService } from '../services/highlight-platform-budget.service';
import { passThroughPickLease } from '../../tokens/__tests__/support/highlight-pick-lease.fake';

// ADR-250's money paths on REAL Postgres: the row lock, the unique keys, the advisory lock of the
// platform ledger and the Json column that says a charge is still pending. Skipped unless
// HIGHLIGHT_PG_SPEC_OWNER_URL names the owner of a THROWAWAY database that has the live-service
// migrations applied (never the app's own database): it deletes every highlight job and cost row.

const OWNER_URL = process.env['HIGHLIGHT_PG_SPEC_OWNER_URL'] ?? '';

vi.mock('../../../../app/config/app.config', () => ({
  AppConfig: {
    get: () => ({ CHAT_SERVICE_URL: 'http://chat.test', INTER_SERVICE_AUTH_TOKEN: 'token' }),
  },
}));

const RATE = {
  rates: {
    inputPerMillionMicroUsd: 1_000_000,
    outputPerMillionMicroUsd: 2_000_000,
    cachedInputPerMillionMicroUsd: null,
    cacheWritePerMillionMicroUsd: null,
    reasoningPerMillionMicroUsd: null,
    costClass: ModelCostClass.STANDARD,
  },
  isPriced: true,
  isFallbackRate: false,
} as unknown as HighlightModelRate;

const GOOD = { content: '{"score": 7}', costMicroUsd: 42 };
const BAD = { content: 'not json', costMicroUsd: 42 };

const client = (connectionString: string): PrismaClient =>
  new PrismaClient({ adapter: new PrismaPg({ connectionString }) });

let prisma: PrismaClient;
let chat: FakeChatSettlement;
let jobId: string;

/** A whole gateway of one replica. Two of them share nothing but the database and chat. */
function replica(): {
  manager: HighlightPickedCallManager;
  recovery: HighlightSpendRecoveryManager;
  budget: HighlightPlatformBudgetService;
} {
  const db = prisma as never;
  const spendRepository = new HighlightSpendRepository(db);
  const meter = new PaygMeter({ authServiceUrl: 'http://auth.test', interServiceToken: 't' });
  const recovery = new HighlightSpendRecoveryManager(spendRepository, meter);
  const spend = new HighlightSpendManager(spendRepository, recovery);
  const billing = new HighlightChargeService(
    new HighlightFixedChargeManager(spendRepository, spend, new HighlightFixedHoldManager(meter)),
    spend,
  );
  const calls = new HighlightModelCallRepository(db);
  const budget = new HighlightPlatformBudgetService(new HighlightPlatformBudgetRepository(db), {
    active: async () => ({ version: 1, config: { platformDailyBudgetMicroUsd: 20_000_000 } }),
  } as never);
  const absorbed = new HighlightAbsorbedCostManager(calls, budget);
  const chatClient = new HighlightChatGenerateClient();
  return {
    manager: new HighlightPickedCallManager(
      calls,
      chatClient,
      {} as HighlightPlatformPickManager,
      absorbed,
      new HighlightPickSettlementManager(calls, chatClient, absorbed, billing),
      billing,
      { rateFor: async () => RATE, maxCallMicroUsd: highlightCallMaxMicroUsd },
      passThroughPickLease,
    ),
    recovery,
    budget,
  };
}

function request(batch = 0): HighlightPickedModelRequest<{ score: number }> {
  return {
    requestId: `hlm:${jobId}:model:0:batch:${String(batch)}:0`,
    jobId,
    userId: 'user-1',
    stage: 'JUDGE',
    prompt: { system: 'judge', user: 'candidates' },
    images: [],
    schema: z.object({ score: z.number().int() }),
    maxOutputTokens: 1000,
    signal: new AbortController().signal,
    position: 0,
    provider: 'GEMINI',
    model: 'gemini-x',
  } as HighlightPickedModelRequest<{ score: number }>;
}

const jobCharged = async (): Promise<bigint> =>
  (await prisma.highlightJob.findUniqueOrThrow({ where: { id: jobId } })).chargedMicroUsd;
const usageRows = (): Promise<number> => prisma.highlightUsageCharge.count({ where: { jobId } });
const openReservations = (): Promise<number> =>
  prisma.highlightSpendReservation.count({ where: { jobId, settledAt: null } });
const pendingCount = async (): Promise<number> => {
  const rows = await prisma.$queryRaw<Array<{ count: number }>>`
    SELECT count(*)::int AS count FROM highlight_model_calls
     WHERE job_id = ${jobId} AND pending_settlement IS NOT NULL`;
  return rows[0]?.count ?? -1;
};

describe.skipIf(OWNER_URL === '')('unusable reply money on real Postgres', () => {
  beforeAll(() => {
    prisma = client(OWNER_URL);
  });

  beforeEach(async () => {
    await prisma.highlightJob.deleteMany({});
    await prisma.highlightUsageCharge.deleteMany({});
    await prisma.highlightProviderCost.deleteMany({});
    jobId = await seedJob(prisma, { status: 'RUNNING' });
    chat = new FakeChatSettlement();
    vi.stubGlobal('fetch', chat.fetch);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  afterAll(async () => {
    await prisma.highlightJob.deleteMany({});
    await prisma.highlightProviderCost.deleteMany({});
    await prisma.$disconnect();
  });

  it('charges a usable reply once and leaves nothing pending and no platform row', async () => {
    chat.answers = [GOOD];
    const { manager } = replica();

    await manager.invoke(request());
    await manager.invoke(request());

    expect(chat.paidMicroUsd()).toBe(42);
    expect(await jobCharged()).toBe(42n);
    expect(await usageRows()).toBe(1);
    expect(await pendingCount()).toBe(0);
    expect(await openReservations()).toBe(0);
    await expect(prisma.highlightProviderCost.count()).resolves.toBe(0);
  });

  it('charges nothing for an unusable reply and keeps its cost in the platform ledger', async () => {
    chat.answers = [BAD, BAD];
    const { manager, budget } = replica();

    await manager.invoke(request());

    expect(chat.paidMicroUsd()).toBe(0);
    expect(await jobCharged()).toBe(0n);
    expect(await usageRows()).toBe(0);
    expect(await openReservations()).toBe(0);
    await expect(budget.absorbedTodayMicroUsd('user-1')).resolves.toBe(40n);
    await expect(budget.countUnusable(jobId, 'GEMINI', 'gemini-x')).resolves.toBe(2);
  });

  it('counts an unknown unpaid cost at the fixed figure, in the day and for the user', async () => {
    chat.answers = [{ lost: true }];
    const { manager, budget } = replica();

    await manager.invoke(request());

    await expect(budget.absorbedTodayMicroUsd('user-1')).resolves.toBe(50_000n);
    await expect(budget.absorbedTodayMicroUsd('someone-else')).resolves.toBe(0n);
  });

  it('a restart between the record and the charge: recovery, then the replay, charge once', async () => {
    chat.answers = [GOOD];
    chat.failSettle = 3;
    const before = replica();
    await before.manager.invoke(request());
    expect(await pendingCount()).toBe(1);
    expect(chat.paidMicroUsd()).toBe(0);
    // The process died: the lease moved on and the sweep closes the reservation first.
    await prisma.highlightSpendReservation.updateMany({
      where: { jobId },
      data: { createdAt: new Date(0) },
    });
    const after = replica();
    await after.recovery.recoverAbandoned(new Date(), 10);

    await after.manager.invoke(request());
    await after.manager.invoke(request());

    expect(chat.generated).toHaveLength(1);
    expect(chat.paidMicroUsd()).toBe(42);
    expect(await pendingCount()).toBe(0);
    expect(await usageRows()).toBe(1);
    expect(await openReservations()).toBe(0);
    await expect(prisma.highlightProviderCost.count()).resolves.toBe(0);
  }, 30_000);

  it('two replicas asking the same request at once charge the user once', async () => {
    chat.answers = [GOOD, GOOD];

    const results = await Promise.allSettled([
      replica().manager.invoke(request()),
      replica().manager.invoke(request()),
    ]);

    // One of them may be refused as a busy request id; the money is the point.
    expect(results.some((result) => result.status === 'fulfilled')).toBe(true);
    expect(chat.paidMicroUsd()).toBe(42);
    expect(await usageRows()).toBe(1);
    expect(await jobCharged()).toBeLessThanOrEqual(
      highlightCallMaxMicroUsd(RATE, { promptChars: 16, imageCount: 0, maxOutputTokens: 1000 }),
    );
    await expect(
      prisma.highlightModelCall.count({ where: { requestId: request().requestId } }),
    ).resolves.toBe(1);
  });

  it('the limits hold on the stored rows, a deleted job included', async () => {
    const { manager } = replica();
    for (const batch of [0, 1]) {
      chat.answers = [BAD, BAD];
      await manager.invoke(request(batch));
    }
    chat.answers = [GOOD];

    await expect(manager.invoke(request(2))).resolves.toMatchObject({ kind: 'REFUSED' });

    await prisma.highlightJob.deleteMany({ where: { id: jobId } });
    await expect(replica().budget.absorbedTodayMicroUsd('user-1')).resolves.toBe(80n);
  });

  it('the highlight worker role cannot write a user’s unpaid cost', async () => {
    const token = testWorkerToken();
    const role = new HighlightWorkerRoleService(new HighlightWorkerRoleRepository(prisma as never));
    await expect(role.provision(token, 10)).resolves.toBe(true);
    const url = new URL(OWNER_URL);
    url.username = 'claw_highlight_worker';
    url.password = '';
    const worker = client(highlightWorkerDatabaseUrl(url.toString(), token));
    const speech = (extra: Record<string, unknown>) =>
      worker.highlightProviderCost.create({
        data: {
          idempotencyKey: `speech-${String(Math.random())}`,
          jobId,
          stage: 'TRANSCRIBE',
          provider: 'stt',
          costMicroUsd: 1n,
          ...extra,
        },
        select: { id: true },
      });

    await expect(speech({})).resolves.toBeDefined();
    await expect(speech({ absorbedUserId: 'victim' })).rejects.toThrow(/42501|speech cost/u);
    await expect(speech({ unusableReply: true })).rejects.toThrow(/42501|speech cost/u);
    await worker.$disconnect();
  }, 60_000);
});
