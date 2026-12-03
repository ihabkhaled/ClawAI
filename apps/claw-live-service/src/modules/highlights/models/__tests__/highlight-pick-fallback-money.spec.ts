// ADR-255 and the money rules under it. The real classes run over a fake database and a fake chat
// that holds money the way chat and auth do: a replacement is asked under its own request id and
// its own reservation; a billed user pays only for a usable reply (ADR-250) and never for a model
// that returned nothing usable; a Free job's replacement is the platform's cost inside the daily
// budget and dial caps; a repeated request id never dials again.

import { HighlightErrorCode, HighlightStage, ModelCostClass } from '@claw/shared-types';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import { FakeChatSettlement } from '../../billing/__tests__/helpers/fake-chat-settlement.helper';
import { highlightBillingHarness } from '../../billing/__tests__/helpers/highlight-billing-harness.helper';
import { highlightCallMaxMicroUsd } from '../../billing/utilities/highlight-call-cost.utility';
import { HighlightModelResultKind } from '../../contracts/enums/highlight-model-result-kind.enum';
import type { HighlightPickedModelRequest } from '../../contracts/types/highlight-model.types';
import type { HighlightModelRate } from '../../contracts/types/highlight-pricing.types';
import { HighlightChatGenerateClient } from '../clients/highlight-chat-generate.client';
import { HighlightAbsorbedCostManager } from '../managers/highlight-absorbed-cost.manager';
import { HighlightPickCandidateManager } from '../managers/highlight-pick-candidate.manager';
import { HighlightPickFallbackManager } from '../managers/highlight-pick-fallback.manager';
import { HighlightPickSettlementManager } from '../managers/highlight-pick-settlement.manager';
import { HighlightPickedCallManager } from '../managers/highlight-picked-call.manager';
import { HighlightPlatformPickManager } from '../managers/highlight-platform-pick.manager';
import { HighlightModelCallRepository } from '../repositories/highlight-model-call.repository';
import { HighlightPlatformBudgetRepository } from '../repositories/highlight-platform-budget.repository';
import { HighlightPlatformBudgetService } from '../services/highlight-platform-budget.service';
import type { HighlightPickReplacementRecord } from '../types/highlight-fallback.types';
import { fakeTokenMeter } from '../../tokens/__tests__/support/highlight-token-meter.fake';
import { passThroughPickLease } from '../../tokens/__tests__/support/highlight-pick-lease.fake';

vi.mock('../../../../app/config/app.config', () => ({
  AppConfig: {
    get: () => ({ CHAT_SERVICE_URL: 'http://chat.test', INTER_SERVICE_AUTH_TOKEN: 'token' }),
  },
}));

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
const DOWN = { status: 400, code: 'CLOUD_PROVIDER_UNAVAILABLE' };
const ID = 'hlm:job1:model:0:batch:0:0';

let harness: ReturnType<typeof highlightBillingHarness>;
let chat: FakeChatSettlement;
let manager: HighlightPickFallbackManager;
let stored: HighlightPickReplacementRecord[];
let budgetConfig: Record<string, unknown>;
let rates: Map<string, HighlightModelRate>;
let freeDials: Array<Record<string, unknown>>;
let freeAnswers: Response[];

const request = (requestId = ID): HighlightPickedModelRequest<{ score: number }> =>
  ({
    requestId,
    jobId: 'job1',
    userId: 'user1',
    stage: HighlightStage.JUDGE,
    prompt: { system: 'judge', user: 'candidates' },
    images: [],
    schema: SCHEMA,
    maxOutputTokens: 1000,
    signal: new AbortController().signal,
    position: 0,
    provider: 'GEMINI',
    model: 'gemini-x',
  }) as HighlightPickedModelRequest<{ score: number }>;

const charged = (): bigint => harness.db.job()['chargedMicroUsd'] as bigint;
const costs = (): Array<Record<string, unknown>> => harness.db.providerCosts.rows;
const openReservations = (): number =>
  harness.db.reservations.rows.filter((row) => row['settledAt'] === null).length;
const requestIds = (): unknown[] => chat.generated.map((body) => body['requestId']);

function build(planSlug: 'pro' | 'free'): void {
  harness = highlightBillingHarness();
  harness.db.addJob({
    planSlug,
    approvedMaxMicroUsd: planSlug === 'free' ? 0n : 10_000_000n,
  });
  stored = [];
  const calls = new HighlightModelCallRepository(harness.db.asPrisma());
  const pricing = {
    rateFor: async (provider: string, model: string) => rates.get(`${provider}/${model}`) ?? RATE,
    maxCallMicroUsd: highlightCallMaxMicroUsd,
  };
  const budget = new HighlightPlatformBudgetService(
    new HighlightPlatformBudgetRepository(harness.db.asPrisma()),
    { active: async () => ({ version: 1, config: budgetConfig }) } as never,
  );
  const client = new HighlightChatGenerateClient();
  const absorbed = new HighlightAbsorbedCostManager(calls, budget);
  const admission = {
    admit: async (_user: string, picks: Array<{ provider: string; model: string }>) =>
      picks.map((pick) => ({ ...pick, supportsVision: false, refusal: null })),
  };
  const platformPicks = new HighlightPlatformPickManager(
    calls,
    client,
    admission as never,
    budget,
    absorbed,
    pricing,
    fakeTokenMeter(),
  );
  const picked = new HighlightPickedCallManager(
    calls,
    client,
    platformPicks,
    absorbed,
    new HighlightPickSettlementManager(calls, client, absorbed, harness.billing),
    harness.billing,
    pricing,
    passThroughPickLease,
  );
  const catalog = {
    fallbackCatalog: async () => ({
      models: [
        {
          provider: 'OPENAI',
          model: 'mini',
          supportsVision: false,
          inputMicroUsd: 1,
          outputMicroUsd: 1,
        },
        {
          provider: 'OPENAI',
          model: 'nano',
          supportsVision: false,
          inputMicroUsd: 1,
          outputMicroUsd: 1,
        },
        {
          provider: 'OPENAI',
          model: 'big',
          supportsVision: false,
          inputMicroUsd: 1,
          outputMicroUsd: 1,
        },
      ],
      downProviders: new Set<string>(),
    }),
  };
  const replacements = {
    jobFacts: async () => ({
      jobId: 'job1',
      userId: 'user1',
      planSlug,
      policyVersion: 1,
      picks: [
        { position: 0, provider: 'GEMINI', model: 'gemini-x', supportsVision: false },
        { position: 1, provider: 'ANTHROPIC', model: 'claude-x', supportsVision: false },
      ],
    }),
    listForJob: async () => stored.map((row) => ({ ...row })),
    create: async (input: { jobId: string } & HighlightPickReplacementRecord) => {
      const { jobId: _jobId, ...row } = input;
      stored.push(row);
      return true;
    },
  };
  manager = new HighlightPickFallbackManager(
    picked,
    calls,
    replacements as never,
    new HighlightPickCandidateManager(admission as never, catalog as never, pricing, undefined),
  );
}

beforeEach(() => {
  budgetConfig = { platformDailyBudgetMicroUsd: 20_000_000 };
  rates = new Map();
  freeDials = [];
  freeAnswers = [];
  chat = new FakeChatSettlement();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('a billed job: the user pays for a usable reply and nothing else', () => {
  beforeEach(() => {
    build('pro');
    vi.stubGlobal('fetch', chat.fetch);
  });

  it('429 on the pick: nothing was charged for it, the replacement is charged once', async () => {
    chat.answers = [DOWN, GOOD];

    const result = await manager.invoke(request());

    expect(result).toMatchObject({
      kind: HighlightModelResultKind.OK,
      provider: 'OPENAI',
      chargedMicroUsd: 42n,
    });
    expect(requestIds()).toEqual([ID, `${ID}:f1`]);
    expect(chat.generated.map((body) => body['model'])).toEqual(['gemini-x', expect.any(String)]);
    expect(chat.settled).toHaveLength(1);
    expect(chat.settled[0]).toMatchObject({ verdict: 'CHARGE' });
    expect(chat.paidMicroUsd()).toBe(42);
    expect(charged()).toBe(42n);
    expect(chat.openHolds()).toHaveLength(0);
    expect(openReservations()).toBe(0);
  });

  it('an unusable reply twice (the platform’s cost), then a usable replacement is the only charge', async () => {
    chat.answers = [BAD, BAD, GOOD];

    const result = await manager.invoke(request());

    expect(result).toMatchObject({ kind: HighlightModelResultKind.OK, chargedMicroUsd: 42n });
    expect(requestIds()).toEqual([ID, `${ID}:repair`, `${ID}:f1`]);
    expect(chat.settled.map((call) => call['verdict'])).toEqual(['RELEASE', 'RELEASE', 'CHARGE']);
    expect(chat.paidMicroUsd()).toBe(42);
    expect(charged()).toBe(42n);
    // The two unusable dials are booked to the platform for this user.
    expect(costs().filter((row) => row['absorbedUserId'] === 'user1')).toHaveLength(2);
    expect(openReservations()).toBe(0);
  });

  it('a replacement dearer than the pick is not asked, and the user is charged nothing', async () => {
    rates.set('GEMINI/gemini-x', RATE);
    for (const model of ['mini', 'nano', 'big']) {
      rates.set(`OPENAI/${model}`, {
        ...RATE,
        rates: { ...RATE.rates, outputPerMillionMicroUsd: 9_000_000 },
      } as HighlightModelRate);
    }
    chat.answers = [DOWN];

    const result = await manager.invoke(request());

    expect(result).toEqual({
      kind: HighlightModelResultKind.REFUSED,
      errorCode: HighlightErrorCode.HIGHLIGHT_MODEL_UNAVAILABLE,
    });
    expect(chat.generated).toHaveLength(1);
    expect(chat.paidMicroUsd()).toBe(0);
    expect(charged()).toBe(0n);
    expect(stored).toEqual([]);
  });

  it('no replacement can raise what the job counts above what its reservations held', async () => {
    chat.answers = [DOWN, DOWN, GOOD];

    await manager.invoke(request());

    expect(stored.map((row) => row.sequence)).toEqual([1, 2]);
    // Each level reserved under its own id; every reservation is closed and only 42 was charged.
    expect(harness.db.reservations.rows.map((row) => row['reservationKey'])).toEqual([
      ID,
      `${ID}:f1`,
      `${ID}:f2`,
    ]);
    expect(openReservations()).toBe(0);
    expect(charged()).toBe(42n);
  });

  it('a repeated request id answers from the record of the replacement and dials nothing', async () => {
    chat.answers = [DOWN, GOOD];
    await manager.invoke(request());

    const again = await manager.invoke(request());

    expect(again).toMatchObject({ kind: HighlightModelResultKind.OK, replayed: true });
    expect(chat.generated).toHaveLength(2);
    expect(chat.settled).toHaveLength(1);
    expect(chat.paidMicroUsd()).toBe(42);
    expect(charged()).toBe(42n);
  });

  it('the user’s wallet or quota still pauses and never swaps the model', async () => {
    chat.answers = [{ status: 402, code: 'PAYG_CREDIT_EXHAUSTED' }];

    await expect(manager.invoke(request())).resolves.toEqual({
      kind: HighlightModelResultKind.PAUSED,
      reason: 'CREDITS',
    });
    expect(chat.generated).toHaveLength(1);
    expect(stored).toEqual([]);
  });

  it('a plan refusal fails the unit as before and swaps nothing', async () => {
    chat.answers = [{ status: 403, code: 'MODEL_NOT_ALLOWED_FOR_PLAN' }];

    await expect(manager.invoke(request())).resolves.toEqual({
      kind: HighlightModelResultKind.REFUSED,
      errorCode: HighlightErrorCode.HIGHLIGHT_MODEL_NOT_ALLOWED,
    });
    expect(stored).toEqual([]);
  });
});

describe('a Free job: ClawAI pays the replacement inside the platform’s budget', () => {
  const platformReply = (content: string): Response =>
    Response.json({
      content,
      inputTokens: 10,
      outputTokens: 5,
      clamped: false,
      platformPaid: true,
    });
  const platformError = (status: number, code: string): Response =>
    Response.json({ statusCode: status, message: 'x', code }, { status });

  beforeEach(() => {
    build('free');
    vi.stubGlobal('fetch', async (_url: string, init: { body?: string }) => {
      freeDials.push(JSON.parse(init.body ?? '{}') as Record<string, unknown>);
      const next = freeAnswers.shift();
      if (next === undefined) throw new Error('no scripted answer');
      return next;
    });
  });

  it('two 429s then a good reply: three dials counted in the Free bucket, nothing on the user', async () => {
    freeAnswers = [
      platformError(400, 'CLOUD_PROVIDER_UNAVAILABLE'),
      platformError(400, 'CLOUD_PROVIDER_UNAVAILABLE'),
      platformReply('{"score": 7}'),
    ];

    const result = await manager.invoke(request());

    expect(result).toMatchObject({ kind: HighlightModelResultKind.OK, chargedMicroUsd: 0n });
    expect(freeDials.map((body) => body['requestId'])).toEqual([ID, `${ID}:f1`, `${ID}:f2`]);
    expect(costs()).toHaveLength(3);
    expect(costs().every((row) => row['freeJob'] === true)).toBe(true);
    // Each attempt id has its own dial allowance: `pick:<attempt id>#<uuid>`.
    expect(costs().map((row) => String(row['idempotencyKey']).split('#')[0])).toEqual([
      `pick:${ID}`,
      `pick:${ID}:f1`,
      `pick:${ID}:f2`,
    ]);
    expect(charged()).toBe(0n);
    expect(harness.db.reservations.rows).toHaveLength(0);
  });

  it('an unusable reply twice, then a good replacement', async () => {
    freeAnswers = [platformReply('no'), platformReply('still no'), platformReply('{"score": 3}')];

    const result = await manager.invoke(request());

    expect(result).toMatchObject({ kind: HighlightModelResultKind.OK, value: { score: 3 } });
    expect(freeDials.map((body) => body['requestId'])).toEqual([ID, `${ID}:repair`, `${ID}:f1`]);
    expect(
      costs().filter((row) => row['unusableReply'] === true && row['absorbedUserId'] === 'user1'),
    ).toHaveLength(2);
  });

  it('a spent daily budget stops the replacement: no further dial and no further swap', async () => {
    // The first dial fails with an unknown cost (counted at the fixed figure); the cap then has
    // room for nothing more.
    const maximum = highlightCallMaxMicroUsd(RATE, {
      promptChars: 'judge'.length + 'candidates'.length + 1,
      imageCount: 0,
      maxOutputTokens: 1000,
    });
    budgetConfig = { platformFreeDailyBudgetMicroUsd: Number(50_000n + maximum - 1n) };
    freeAnswers = [platformError(502, 'CLOUD_PROVIDER_ERROR')];

    const result = await manager.invoke(request());

    expect(result).toEqual({
      kind: HighlightModelResultKind.TRANSIENT,
      errorCode: HighlightErrorCode.HIGHLIGHT_CAPACITY,
    });
    expect(freeDials).toHaveLength(1);
    // The failed pick was replaced once; the replacement could not be paid for today.
    expect(stored).toHaveLength(1);
  });

  it('a repeated request id answers from the record and dials nothing', async () => {
    freeAnswers = [platformError(400, 'CLOUD_PROVIDER_UNAVAILABLE'), platformReply('{"score": 7}')];
    await manager.invoke(request());

    const again = await manager.invoke(request());

    expect(again).toMatchObject({ kind: HighlightModelResultKind.OK, replayed: true });
    expect(freeDials).toHaveLength(2);
    expect(costs()).toHaveLength(2);
  });
});
