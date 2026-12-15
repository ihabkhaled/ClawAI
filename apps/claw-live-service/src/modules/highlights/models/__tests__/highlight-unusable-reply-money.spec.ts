// ADR-250: a model call whose reply is unusable (not readable, empty, blocked, cut off) is never
// charged to the user. The platform books what the provider cost it, a model that keeps failing
// stops being called for the job, one user cannot burn more than a day's limit, and no crash, replay
// or lost answer ever charges anything twice. The real classes run over a fake database and a fake
// chat that holds money the way chat and auth do.

import { HighlightErrorCode, ModelCostClass } from '@claw/shared-types';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import { FakeChatSettlement } from '../../billing/__tests__/helpers/fake-chat-settlement.helper';
import { highlightBillingHarness } from '../../billing/__tests__/helpers/highlight-billing-harness.helper';
import { highlightCallMaxMicroUsd } from '../../billing/utilities/highlight-call-cost.utility';
import { HIGHLIGHT_DEFAULT_UNPAID_DAILY_LIMIT_MICRO_USD } from '../../contracts/constants/highlight-policy.constants';
import { HighlightModelResultKind } from '../../contracts/enums/highlight-model-result-kind.enum';
import type { HighlightPickedModelRequest } from '../../contracts/types/highlight-model.types';
import type { HighlightModelRate } from '../../contracts/types/highlight-pricing.types';
import { HighlightChatGenerateClient } from '../clients/highlight-chat-generate.client';
import {
  HIGHLIGHT_UNUSABLE_MODEL_HARD_LIMIT,
  HIGHLIGHT_UNUSABLE_MODEL_STOP_AFTER,
} from '../constants/highlight-absorbed.constants';
import { HighlightAbsorbedCostManager } from '../managers/highlight-absorbed-cost.manager';
import { HighlightPickSettlementManager } from '../managers/highlight-pick-settlement.manager';
import { HighlightPickedCallManager } from '../managers/highlight-picked-call.manager';
import type { HighlightPlatformPickManager } from '../managers/highlight-platform-pick.manager';
import { HighlightModelCallRepository } from '../repositories/highlight-model-call.repository';
import { HighlightPlatformBudgetRepository } from '../repositories/highlight-platform-budget.repository';
import { HighlightPlatformBudgetService } from '../services/highlight-platform-budget.service';
import { passThroughPickLease } from '../../tokens/__tests__/support/highlight-pick-lease.fake';

vi.mock('../../../../app/config/app.config', () => ({
  AppConfig: {
    get: () => ({ CHAT_SERVICE_URL: 'http://chat.test', INTER_SERVICE_AUTH_TOKEN: 'token' }),
  },
}));

/** The policy default of unpaidDailyLimitMicroUsd (ADR-305): 1 USD. */
const DAILY_LIMIT = BigInt(HIGHLIGHT_DEFAULT_UNPAID_DAILY_LIMIT_MICRO_USD);

/** 1 and 2 USD per million tokens: 10 in and 5 out cost 20 micro-USD. */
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

const SCHEMA = z.object({ score: z.number().int() });
const GOOD = { content: '{"score": 7}', costMicroUsd: 42 };
const BAD = { content: '{"scores": [{"candidateId": "c0', costMicroUsd: 42 };

let harness: ReturnType<typeof highlightBillingHarness>;
let chat: FakeChatSettlement;
let calls: HighlightModelCallRepository;
let manager: HighlightPickedCallManager;
let budgetConfig: Record<string, unknown>;
/** The platform path a user over the daily limit is sent to (ADR-305). */
const platformInvoke = vi.fn();

function request(
  overrides: Partial<HighlightPickedModelRequest<{ score: number }>> = {},
): HighlightPickedModelRequest<{ score: number }> {
  return {
    requestId: 'hlm:job1:model:0:batch:0:0',
    jobId: 'job1',
    userId: 'user1',
    stage: 'JUDGE',
    prompt: { system: 'judge', user: 'candidates' },
    images: [],
    schema: SCHEMA,
    maxOutputTokens: 1000,
    signal: new AbortController().signal,
    position: 0,
    provider: 'GEMINI',
    model: 'gemini-x',
    ...overrides,
  } as HighlightPickedModelRequest<{ score: number }>;
}

const batch = (index: number): HighlightPickedModelRequest<{ score: number }> =>
  request({ requestId: `hlm:job1:model:0:batch:${String(index)}:0` });

const charged = (): bigint => harness.db.job()['chargedMicroUsd'] as bigint;
const costs = (): Array<Record<string, unknown>> => harness.db.providerCosts.rows;
const absorbed = (): Array<Record<string, unknown>> =>
  costs().filter((row) => row['absorbedUserId'] === 'user1');
const openReservations = (): number =>
  harness.db.reservations.rows.filter((row) => row['settledAt'] === null).length;

function build(): void {
  calls = new HighlightModelCallRepository(harness.db.asPrisma());
  const pricing = { rateFor: async () => RATE, maxCallMicroUsd: highlightCallMaxMicroUsd };
  const budget = new HighlightPlatformBudgetService(
    new HighlightPlatformBudgetRepository(harness.db.asPrisma()),
    { active: async () => ({ version: 1, config: budgetConfig }) } as never,
  );
  const client = new HighlightChatGenerateClient();
  const absorbedCosts = new HighlightAbsorbedCostManager(calls, budget);
  const settlement = new HighlightPickSettlementManager(
    calls,
    client,
    absorbedCosts,
    harness.billing,
  );
  manager = new HighlightPickedCallManager(
    calls,
    client,
    // Reached only by a user over the daily unpaid limit.
    { invoke: platformInvoke } as unknown as HighlightPlatformPickManager,
    absorbedCosts,
    settlement,
    harness.billing,
    pricing,
    passThroughPickLease,
  );
}

beforeEach(() => {
  harness = highlightBillingHarness();
  harness.db.addJob({ planSlug: 'pro', approvedMaxMicroUsd: 10_000_000n });
  budgetConfig = { platformDailyBudgetMicroUsd: 20_000_000 };
  chat = new FakeChatSettlement();
  vi.stubGlobal('fetch', chat.fetch);
  build();
});

afterEach(() => {
  platformInvoke.mockReset();
  vi.unstubAllGlobals();
});

describe('a usable reply is charged exactly once, after its record exists', () => {
  it('asks chat to hold only, records, then tells chat to charge', async () => {
    chat.answers = [GOOD];

    const result = await manager.invoke(request());

    expect(result).toMatchObject({ kind: 'OK', chargedMicroUsd: 42n, costMicroUsd: 42n });
    expect(chat.generated[0]).toMatchObject({ settlement: 'CALLER' });
    expect(chat.settled).toHaveLength(1);
    expect(chat.settled[0]).toMatchObject({ verdict: 'CHARGE', userId: 'user1' });
    expect(chat.paidMicroUsd()).toBe(42);
    expect(charged()).toBe(42n);
    expect(harness.db.modelCalls.rows).toEqual([
      expect.objectContaining({ chargedMicroUsd: 42n, costDisclosed: true }),
    ]);
    expect(harness.db.modelCalls.rows[0]?.['pendingSettlement'] ?? null).toBeNull();
    // The user paid, so nothing is the platform's.
    expect(costs()).toHaveLength(0);
  });

  it('a replay calls nothing and charges nothing', async () => {
    chat.answers = [GOOD];
    await manager.invoke(request());

    const again = await manager.invoke(request());

    expect(again).toMatchObject({ kind: 'OK', replayed: true });
    expect(chat.generated).toHaveLength(1);
    expect(chat.settled).toHaveLength(1);
    expect(chat.paidMicroUsd()).toBe(42);
    expect(charged()).toBe(42n);
  });
});

describe('an unusable reply is never charged to the user', () => {
  it.each([
    ['unreadable JSON', BAD],
    ['an empty answer', { content: '', costMicroUsd: 42 }],
    ['the wrong shape', { content: '{"score": "high"}', costMicroUsd: 42 }],
  ])('%s, asked again once, costs the user nothing', async (_label, answer) => {
    chat.answers = [answer, answer];

    await expect(manager.invoke(request())).resolves.toEqual({
      kind: HighlightModelResultKind.INVALID_REPLY,
      errorCode: HighlightErrorCode.HIGHLIGHT_MODEL_REPLY_INVALID,
      pickFault: 'HIGHLIGHT_MODEL_REPLY_INVALID',
    });

    expect(chat.paidMicroUsd()).toBe(0);
    expect(chat.openHolds()).toHaveLength(0);
    expect(chat.settled.map((call) => call['verdict'])).toEqual(['RELEASE', 'RELEASE']);
    expect(charged()).toBe(0n);
    expect(harness.db.charges.rows).toHaveLength(0);
    expect(openReservations()).toBe(0);
    // The provider's cost stays in the platform's books: 20 micro-USD a call.
    expect(absorbed()).toEqual([
      expect.objectContaining({ costMicroUsd: 20n, unusableReply: true, succeeded: false }),
      expect.objectContaining({ costMicroUsd: 20n, unusableReply: true, succeeded: false }),
    ]);
  });

  it('prices the hidden thinking tokens the provider billed the platform', async () => {
    chat.answers = [
      { ...BAD, unreportedOutputTokens: 1000 },
      { ...GOOD, costMicroUsd: 5 },
    ];

    // Room enough (5,000) that this is a plain unusable reply and not a cut-off one (ADR-305).
    await manager.invoke(request({ maxOutputTokens: 5000 }));

    expect(absorbed()).toEqual([expect.objectContaining({ costMicroUsd: 2020n })]);
    expect(chat.paidMicroUsd()).toBe(5);
    expect(charged()).toBe(5n);
  });

  it.each([
    ['CLOUD_PROVIDER_EMPTY_RESPONSE', 400],
    ['MODEL_REASONED_NO_ANSWER', 502],
  ])(
    'a blocked or empty answer (%s) is asked once more and never charged',
    async (code, status) => {
      chat.answers = [
        { status, code },
        { status, code },
      ];

      await expect(manager.invoke(request())).resolves.toMatchObject({
        kind: HighlightModelResultKind.INVALID_REPLY,
      });

      expect(chat.generated).toHaveLength(2);
      expect(chat.paidMicroUsd()).toBe(0);
      expect(charged()).toBe(0n);
      // What it cost is unknown, which is never zero.
      expect(absorbed()).toHaveLength(2);
      expect(absorbed()[0]?.['costMicroUsd']).toBeNull();
    },
  );

  it('a reply cut by the balance pauses the job and is not charged either', async () => {
    chat.answers = [{ ...BAD, clamped: true }];

    await expect(manager.invoke(request())).resolves.toEqual({
      kind: HighlightModelResultKind.PAUSED,
      reason: 'CREDITS',
    });

    expect(chat.paidMicroUsd()).toBe(0);
    expect(charged()).toBe(0n);
    expect(absorbed()).toHaveLength(1);
  });

  it.each([
    ['a timeout or a lost connection', { lost: true } as const],
    ['a server error', { status: 502 } as const],
  ])('%s charges the user nothing and books an unknown platform cost', async (_label, answer) => {
    chat.answers = [answer];

    await expect(manager.invoke(request())).resolves.toMatchObject({
      kind: HighlightModelResultKind.TRANSIENT,
    });

    expect(chat.settled).toHaveLength(0);
    expect(chat.paidMicroUsd()).toBe(0);
    expect(charged()).toBe(0n);
    expect(absorbed()).toEqual([
      expect.objectContaining({ costMicroUsd: null, unusableReply: false }),
    ]);
  });

  it('a retry after a lost connection reuses the open hold and charges it once', async () => {
    chat.answers = [{ lost: true }, GOOD];
    await manager.invoke(request());

    await manager.invoke(request());

    expect(chat.holds).toHaveLength(1);
    expect(chat.paidMicroUsd()).toBe(42);
    expect(charged()).toBe(42n);
  });

  it.each([
    ['a request that never reached chat', { notSent: true } as const],
    ['a rate limit', { status: 429, code: 'PROVIDER_RATE_LIMITED' } as const],
    ['a refusal of the pick', { status: 403, code: 'HIGHLIGHT_MODEL_NOT_ALLOWED' } as const],
  ])('%s costs nobody anything and leaves no platform row', async (_label, answer) => {
    chat.answers = [answer];

    await manager.invoke(request());

    expect(charged()).toBe(0n);
    expect(costs()).toHaveLength(0);
  });
});

describe('crashes between steps never charge twice', () => {
  it('a record that cannot be written releases the hold, and the retry charges once', async () => {
    const record = vi.spyOn(calls, 'record').mockRejectedValueOnce(new Error('db down'));
    chat.answers = [GOOD, GOOD];

    await expect(manager.invoke(request())).rejects.toThrow('db down');
    expect(chat.paidMicroUsd()).toBe(0);
    expect(chat.openHolds()).toHaveLength(0);
    expect(charged()).toBe(0n);
    record.mockRestore();

    await expect(manager.invoke(request())).resolves.toMatchObject({ kind: 'OK' });
    expect(chat.paidMicroUsd()).toBe(42);
    expect(charged()).toBe(42n);
  });

  it('a crash after the record and before the charge: the replay charges the same hold once', async () => {
    chat.answers = [GOOD];
    chat.failSettle = 3;
    const first = await manager.invoke(request());
    expect(first).toEqual({
      kind: HighlightModelResultKind.TRANSIENT,
      errorCode: HighlightErrorCode.HIGHLIGHT_BILLING_UNAVAILABLE,
    });
    expect(chat.paidMicroUsd()).toBe(0);
    expect(harness.db.modelCalls.rows[0]?.['pendingSettlement']).toBeTruthy();

    const replay = await manager.invoke(request());
    await manager.invoke(request());

    expect(replay).toMatchObject({ kind: 'OK', replayed: true, chargedMicroUsd: 42n });
    expect(chat.generated).toHaveLength(1);
    expect(chat.holds).toHaveLength(1);
    expect(chat.paidMicroUsd()).toBe(42);
    expect(charged()).toBe(42n);
    expect(openReservations()).toBe(0);
    expect(costs()).toHaveLength(0);
  });

  it('a charge whose answer was lost is not charged again', async () => {
    chat.answers = [GOOD];
    chat.loseSettleAnswer = 1;

    const result = await manager.invoke(request());

    expect(result).toMatchObject({ kind: 'OK' });
    expect(chat.holds).toHaveLength(1);
    expect(chat.paidMicroUsd()).toBe(42);
    // Chat can only say it was settled already: the job counts the reserved maximum.
    expect(charged()).toBeGreaterThanOrEqual(42n);
    expect(harness.db.charges.rows).toHaveLength(1);
  });

  it('a hold the sweeper took back during an outage is never taken again', async () => {
    chat.answers = [GOOD];
    chat.failSettle = 3;
    await manager.invoke(request());
    chat.sweep();

    await expect(manager.invoke(request())).resolves.toMatchObject({ kind: 'OK' });

    expect(chat.generated).toHaveLength(1);
    expect(chat.paidMicroUsd()).toBe(0);
    expect(harness.db.modelCalls.rows[0]?.['pendingSettlement'] ?? null).toBeNull();
  });

  it('a pending reply that no longer fits its schema is released and counts nothing', async () => {
    chat.answers = [GOOD];
    chat.failSettle = 3;
    await manager.invoke(request());

    await expect(
      manager.invoke(request({ schema: z.object({ other: z.string() }) as never })),
    ).resolves.toMatchObject({ kind: HighlightModelResultKind.INVALID_REPLY });

    expect(chat.paidMicroUsd()).toBe(0);
    expect(chat.openHolds()).toHaveLength(0);
    expect(charged()).toBe(0n);
    expect(openReservations()).toBe(0);
    expect(harness.db.modelCalls.rows[0]?.['pendingSettlement'] ?? null).toBeNull();
  });

  it('a worker that died mid-call leaves a reservation recovery closes at zero', async () => {
    await harness.billing.reserveModelSpend('job1', 'hlm:job1:model:0:batch:0:0', 500n);
    harness.db.setJob({ generation: 2 });
    chat.answers = [GOOD];

    await manager.invoke(request());

    expect(charged()).toBe(42n);
    expect(openReservations()).toBe(0);
  });

  it('a second replica that lost the record race never releases the winner’s hold', async () => {
    chat.answers = [GOOD, GOOD];
    const realRecord = calls.record.bind(calls);
    vi.spyOn(calls, 'record').mockImplementationOnce(async (input) => {
      await realRecord(input);
      return false;
    });

    await manager.invoke(request());

    expect(chat.paidMicroUsd()).toBe(42);
    expect(chat.settled.map((call) => call['verdict'])).toEqual(['CHARGE']);
  });
});

describe('what one model or one user can burn is bounded', () => {
  async function failBatches(count: number): Promise<Array<{ kind: string }>> {
    const results = [];
    for (let index = 0; index < count; index += 1) {
      chat.answers = [BAD, BAD];
      results.push(await manager.invoke(batch(index)));
    }
    return results;
  }

  it('a model that keeps failing stops being called for that job', async () => {
    const results = await failBatches(4);

    expect(chat.generated).toHaveLength(HIGHLIGHT_UNUSABLE_MODEL_STOP_AFTER);
    expect(results.at(-1)).toEqual({
      kind: HighlightModelResultKind.REFUSED,
      errorCode: HighlightErrorCode.HIGHLIGHT_MODEL_REPLY_INVALID,
      pickFault: 'HIGHLIGHT_MODEL_REPLY_INVALID',
    });
    expect(chat.paidMicroUsd()).toBe(0);
  });

  it('another pick of the same job is still called', async () => {
    await failBatches(3);
    chat.answers = [GOOD];

    await expect(
      manager.invoke(
        request({ requestId: 'hlm:job1:model:0:batch:9:1', position: 1, model: 'gemini-y' }),
      ),
    ).resolves.toMatchObject({ kind: 'OK' });
  });

  it('a model that mostly answers is stopped only at the hard limit', async () => {
    for (let index = 0; index < HIGHLIGHT_UNUSABLE_MODEL_HARD_LIMIT + 4; index += 1) {
      chat.answers = [BAD, GOOD];
      await manager.invoke(batch(index));
    }

    const unusable = absorbed().filter((row) => row['unusableReply'] === true);
    expect(unusable).toHaveLength(HIGHLIGHT_UNUSABLE_MODEL_HARD_LIMIT);
  });

  it('a user over the daily limit goes to the platform path, in any job, deleted ones included, and the job goes on', async () => {
    harness.db.providerCosts.insert({
      idempotencyKey: 'absorbed:gone',
      jobId: 'a-deleted-job',
      provider: 'OPENAI',
      model: 'other',
      costMicroUsd: DAILY_LIMIT,
      absorbedUserId: 'user1',
      unusableReply: true,
    });
    platformInvoke.mockResolvedValueOnce({ kind: HighlightModelResultKind.OK });

    await expect(manager.invoke(request())).resolves.toEqual({ kind: HighlightModelResultKind.OK });
    // Not a refusal any more: the billed path dialled nothing and reserved nothing.
    expect(platformInvoke).toHaveBeenCalledTimes(1);
    expect(chat.generated).toHaveLength(0);
    expect(openReservations()).toBe(0);
  });

  it('another user is not affected by that limit', async () => {
    harness.db.providerCosts.insert({
      idempotencyKey: 'absorbed:other',
      costMicroUsd: DAILY_LIMIT,
      absorbedUserId: 'someone-else',
    });
    chat.answers = [GOOD];

    await expect(manager.invoke(request())).resolves.toMatchObject({ kind: 'OK' });
    expect(platformInvoke).not.toHaveBeenCalled();
  });

  it('the platform’s daily budget still applies: nothing is dialled once it is spent', async () => {
    budgetConfig = { platformDailyBudgetMicroUsd: 10_000 };

    await expect(manager.invoke(request())).resolves.toEqual({
      kind: HighlightModelResultKind.TRANSIENT,
      errorCode: HighlightErrorCode.HIGHLIGHT_CAPACITY,
    });
    expect(chat.generated).toHaveLength(0);
  });

  it('one request id is dialled for unpaid answers at most three times', async () => {
    chat.answers = [{ lost: true }, { lost: true }, { lost: true }, GOOD];
    for (let attempt = 0; attempt < 3; attempt += 1) await manager.invoke(request());

    await expect(manager.invoke(request())).resolves.toMatchObject({
      kind: HighlightModelResultKind.REFUSED,
    });
    expect(chat.generated).toHaveLength(3);
  });

  it('an outage that never reaches chat uses up none of those tries', async () => {
    chat.answers = Array.from({ length: 6 }, () => ({ notSent: true }) as const);
    for (let attempt = 0; attempt < 6; attempt += 1) await manager.invoke(request());
    chat.answers = [GOOD];

    await expect(manager.invoke(request())).resolves.toMatchObject({ kind: 'OK' });
  });
});

describe('a reply cut off by our own output limit is ours, not the model’s or the user’s (ADR-305)', () => {
  /** The verdict stopped mid-way after exactly the output room the call asked for (request(): 1000). */
  const CUT = { content: '{"scores": [{"candidateId": "c0', costMicroUsd: 42, outputTokens: 1000 };
  /** The retry has twice the room, so a reply cut off again used all 2,000 tokens. */
  const CUT_AGAIN = { ...CUT, outputTokens: 2000 };

  it('is asked once more with twice the room, and then answers and is charged once', async () => {
    chat.answers = [CUT, GOOD];

    await expect(manager.invoke(request())).resolves.toMatchObject({ kind: 'OK' });

    expect(chat.generated.map((body) => body['maxTokens'])).toEqual([1000, 2000]);
    expect(chat.paidMicroUsd()).toBe(42);
    expect(chat.settled.map((call) => call['verdict'])).toEqual(['RELEASE', 'CHARGE']);
    expect(openReservations()).toBe(0);
  });

  it('is attributed to the user for the books but counts no strike against the model', async () => {
    chat.answers = [CUT, GOOD];

    await manager.invoke(request());

    expect(absorbed()).toHaveLength(1);
    expect(costs().filter((row) => row['unusableReply'] === true)).toHaveLength(0);
    // The platform still paid for the cut-off call: its row stays in the platform's daily books.
    expect(costs()).toEqual([
      expect.objectContaining({ succeeded: false, unusableReply: false, costMicroUsd: 2010n }),
    ]);
  });

  it('cut off again is named HIGHLIGHT_MODEL_REPLY_CUT_OFF, costs the user nothing and may be replaced', async () => {
    chat.answers = [CUT, CUT_AGAIN];

    await expect(manager.invoke(request())).resolves.toEqual({
      kind: HighlightModelResultKind.INVALID_REPLY,
      errorCode: HighlightErrorCode.HIGHLIGHT_MODEL_REPLY_CUT_OFF,
      cutOff: true,
      pickFault: 'HIGHLIGHT_MODEL_REPLY_INVALID',
    });

    expect(chat.paidMicroUsd()).toBe(0);
    expect(charged()).toBe(0n);
    expect(openReservations()).toBe(0);
  });

  it('never stops the model for the job: the rows are the user’s for the books but no strike', async () => {
    for (let index = 0; index < HIGHLIGHT_UNUSABLE_MODEL_HARD_LIMIT + 4; index += 1) {
      chat.answers = [CUT, CUT_AGAIN];
      await manager.invoke(batch(index));
    }

    // A model that gave `unusableReply` rows this often would have been refused after 4 (or 8).
    expect(chat.generated).toHaveLength((HIGHLIGHT_UNUSABLE_MODEL_HARD_LIMIT + 4) * 2);
    expect(costs().filter((row) => row['unusableReply'] === true)).toHaveLength(0);
  });

  it('a hidden-thinking reply that used the whole room is the same: asked again, not a strike', async () => {
    chat.answers = [{ ...BAD, unreportedOutputTokens: 1000 }, GOOD];

    await expect(manager.invoke(request())).resolves.toMatchObject({ kind: 'OK' });

    expect(costs().filter((row) => row['unusableReply'] === true)).toHaveLength(0);
  });
});

describe('the daily unpaid limit is a policy setting and never fails a job (ADR-305)', () => {
  const overLimit = (userId: string, micro: bigint): void => {
    harness.db.providerCosts.insert({
      idempotencyKey: `absorbed:${userId}`,
      jobId: 'gone',
      provider: 'OPENAI',
      model: 'other',
      costMicroUsd: micro,
      absorbedUserId: userId,
      unusableReply: true,
    });
  };
  const absorbedManager = (): HighlightAbsorbedCostManager =>
    new HighlightAbsorbedCostManager(
      calls,
      new HighlightPlatformBudgetService(
        new HighlightPlatformBudgetRepository(harness.db.asPrisma()),
        { active: async () => ({ version: 1, config: budgetConfig }) } as never,
      ),
    );

  it('an admin plan never reaches it', async () => {
    harness.db.setJob({ planSlug: 'admin' });
    overLimit('user1', DAILY_LIMIT * 5n);
    chat.answers = [GOOD];

    await expect(absorbedManager().dailyLimitReached(request())).resolves.toBe(false);
    await expect(manager.invoke(request())).resolves.toMatchObject({ kind: 'OK' });
    expect(platformInvoke).not.toHaveBeenCalled();
  });

  it('a user just under it keeps the billed path', async () => {
    overLimit('user1', DAILY_LIMIT - 1n);
    chat.answers = [GOOD];

    await expect(manager.invoke(request())).resolves.toMatchObject({ kind: 'OK' });
    expect(platformInvoke).not.toHaveBeenCalled();
  });

  it('reads the policy’s own number: 500 micro-USD sends the user to the platform path', async () => {
    budgetConfig = { ...budgetConfig, unpaidDailyLimitMicroUsd: 500 };
    overLimit('user1', 500n);

    await expect(absorbedManager().dailyLimitReached(request())).resolves.toBe(true);
  });

  it('a limit of zero sends every call of the user to the platform path', async () => {
    budgetConfig = { ...budgetConfig, unpaidDailyLimitMicroUsd: 0 };

    await expect(absorbedManager().dailyLimitReached(request())).resolves.toBe(true);
  });
});
