// A delivered pick whose charge was not confirmed before auth released the hold (15 minutes) is
// owed, not lost (ADR-280): it is written to live_owed_charges with the stored reply and the shared
// collector takes it exactly once. The real picked-call, settlement and collector classes run over a
// fake database, chat and meter.

import type { PaygMeter } from '@claw/shared-entitlements';
import { ModelCostClass, PaygSurface } from '@claw/shared-types';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import type { LiveOwedCharge } from '../../../../generated/prisma';
import { LiveOwedCollectManager } from '../../../billing/managers/live-owed-collect.manager';
import type { LiveOwedPricingManager } from '../../../billing/managers/live-owed-pricing.manager';
import { LiveOwedChargeRepository } from '../../../billing/repositories/live-owed-charge.repository';
import { FakeChatSettlement } from '../../billing/__tests__/helpers/fake-chat-settlement.helper';
import { highlightBillingHarness } from '../../billing/__tests__/helpers/highlight-billing-harness.helper';
import type { HighlightAuthDebitClient } from '../../billing/clients/highlight-auth-debit.client';
import { highlightCallMaxMicroUsd } from '../../billing/utilities/highlight-call-cost.utility';
import type { HighlightPickedModelRequest } from '../../contracts/types/highlight-model.types';
import type { HighlightModelRate } from '../../contracts/types/highlight-pricing.types';
import { passThroughPickLease } from '../../tokens/__tests__/support/highlight-pick-lease.fake';
import { HighlightChatGenerateClient } from '../clients/highlight-chat-generate.client';
import { HighlightAbsorbedCostManager } from '../managers/highlight-absorbed-cost.manager';
import { HighlightPickSettlementManager } from '../managers/highlight-pick-settlement.manager';
import { HighlightPickedCallManager } from '../managers/highlight-picked-call.manager';
import type { HighlightPlatformPickManager } from '../managers/highlight-platform-pick.manager';
import { HighlightModelCallRepository } from '../repositories/highlight-model-call.repository';
import { HighlightPlatformBudgetRepository } from '../repositories/highlight-platform-budget.repository';
import { HighlightPlatformBudgetService } from '../services/highlight-platform-budget.service';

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

const REQUEST_ID = 'hlm:job1:model:0:batch:0:0';
const MINUTE = 60_000;

let harness: ReturnType<typeof highlightBillingHarness>;
let chat: FakeChatSettlement;
let manager: HighlightPickedCallManager;
let collector: LiveOwedCollectManager;
/** What auth's wallet record says was debited under the request id. */
let debited: number;
const meter = {
  reserve: vi.fn(async () => ({ metered: true, reservationId: 'new-hold', clamped: false })),
  finalize: vi.fn(async (hold: { reservationId: string }) => ({
    settled: hold.reservationId === 'new-hold',
  })),
  release: vi.fn(async () => {}),
};

function request(schema: z.ZodType = z.object({ score: z.number() })) {
  return {
    requestId: REQUEST_ID,
    jobId: 'job1',
    userId: 'user1',
    stage: 'JUDGE',
    prompt: { system: 'judge', user: 'candidates' },
    images: [],
    schema,
    maxOutputTokens: 1000,
    signal: new AbortController().signal,
    position: 0,
    provider: 'GEMINI',
    model: 'gemini-x',
  } as unknown as HighlightPickedModelRequest<unknown>;
}

const owedRows = (): Array<Record<string, unknown>> => harness.db.owed.rows;
const openOwed = (): Array<Record<string, unknown>> =>
  owedRows().filter((row) => row['settledAt'] === null);

/** The collector's passes, each a little later, on the row as it is stored by then. */
async function collect(passes: number): Promise<void> {
  for (let pass = 0; pass < passes; pass += 1) {
    const [row] = openOwed();
    if (row === undefined) return;
    await collector.collect(
      { ...row } as unknown as LiveOwedCharge,
      new Date(Date.now() + (pass + 1) * 20 * MINUTE),
    );
  }
}

beforeEach(() => {
  harness = highlightBillingHarness();
  harness.db.addJob({ planSlug: 'pro', approvedMaxMicroUsd: 10_000_000n });
  chat = new FakeChatSettlement();
  vi.stubGlobal('fetch', chat.fetch);
  vi.clearAllMocks();
  debited = 0;
  const prisma = harness.db.asPrisma();
  const calls = new HighlightModelCallRepository(prisma);
  const client = new HighlightChatGenerateClient();
  const budget = new HighlightPlatformBudgetService(new HighlightPlatformBudgetRepository(prisma), {
    active: async () => ({ version: 1, config: { platformDailyBudgetMicroUsd: 20_000_000 } }),
  } as never);
  const absorbed = new HighlightAbsorbedCostManager(calls, budget);
  manager = new HighlightPickedCallManager(
    calls,
    client,
    {} as HighlightPlatformPickManager,
    absorbed,
    new HighlightPickSettlementManager(calls, client, absorbed, harness.billing),
    harness.billing,
    { rateFor: async () => RATE, maxCallMicroUsd: highlightCallMaxMicroUsd },
    passThroughPickLease,
  );
  collector = new LiveOwedCollectManager(
    new LiveOwedChargeRepository(prisma),
    {} as LiveOwedPricingManager,
    meter as unknown as PaygMeter,
    {
      debits: async () => new Map([['owed', debited]]),
    } as unknown as HighlightAuthDebitClient,
  );
  chat.answers = [{ content: '{"score": 7}', costMicroUsd: 42 }];
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('a billed pick whose charge was not confirmed in time', () => {
  it('is still owed after auth released the hold, and is collected exactly once', async () => {
    chat.failSettle = 3;
    await manager.invoke(request());
    chat.sweep();
    await manager.invoke(request());
    expect(chat.paidMicroUsd()).toBe(0);

    expect(openOwed()).toEqual([
      expect.objectContaining({
        chargeKey: REQUEST_ID,
        userId: 'user1',
        surface: PaygSurface.HIGHLIGHT_MODELS,
        provider: 'GEMINI',
        model: 'gemini-x',
        promptTokens: 10,
        completionTokens: 5,
        microUsd: null,
      }),
    ]);

    await collect(5);

    expect(openOwed()).toHaveLength(0);
    expect(owedRows()[0]?.['outcome']).toBe('COLLECTED');
    expect(meter.reserve).toHaveBeenCalledTimes(1);
    expect(meter.reserve).toHaveBeenCalledWith(
      expect.objectContaining({ requestId: REQUEST_ID, promptTokens: 10 }),
    );
  });

  it('is owed even when nothing ever replays the unit (the job ended)', async () => {
    chat.failSettle = 3;
    await manager.invoke(request());
    expect(openOwed()).toHaveLength(1);
  });

  it('takes nothing when the lost answer had already charged the user', async () => {
    chat.loseSettleAnswer = 3;
    await manager.invoke(request());
    await manager.invoke(request());
    debited = 42;
    meter.finalize.mockResolvedValueOnce({ settled: false });

    await collect(5);

    expect(openOwed()).toHaveLength(0);
    expect(meter.reserve).not.toHaveBeenCalled();
    expect(chat.paidMicroUsd()).toBe(42);
  });
});

describe('a billed pick that was charged or given back', () => {
  it('owes nothing once chat confirmed the charge', async () => {
    await manager.invoke(request());

    expect(chat.paidMicroUsd()).toBe(42);
    expect(openOwed()).toHaveLength(0);
    expect(owedRows()[0]?.['outcome']).toBe('COLLECTED');
  });

  it('owes nothing for a stored reply that can no longer be used', async () => {
    chat.failSettle = 3;
    await manager.invoke(request());

    await manager.invoke(request(z.object({ other: z.string() })));

    expect(openOwed()).toHaveLength(0);
    expect(owedRows()[0]?.['outcome']).toBe('NOTHING_DUE');
  });
});
