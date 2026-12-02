// Owner decision 2026-11-30: ClawAI pays the judge and clip-copy models of a Free job, with ANY
// provider the Free plan allows. The call goes to chat's internal generate with `platformPaid: true`
// (no wallet, no token quota; chat re-checks the pick), is reserved against the Free daily cap
// before it is sent, and never adds to what the user is shown as spent. chat keeps no replay for
// these calls, so live's record and per-request dial cap stand. A paid job's call is unchanged.
// Only the network is faked.

import {
  HighlightErrorCode,
  type HighlightModelAdmissionView,
  HighlightStage,
  ModelCostClass,
} from '@claw/shared-types';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import { highlightBillingHarness } from '../../billing/__tests__/helpers/highlight-billing-harness.helper';
import { highlightCallMaxMicroUsd } from '../../billing/utilities/highlight-call-cost.utility';
import { HighlightModelResultKind } from '../../contracts/enums/highlight-model-result-kind.enum';
import type { HighlightPickedModelRequest } from '../../contracts/types/highlight-model.types';
import type { HighlightModelRate } from '../../contracts/types/highlight-pricing.types';
import { HighlightChatGenerateClient } from '../clients/highlight-chat-generate.client';
import { HighlightAbsorbedCostManager } from '../managers/highlight-absorbed-cost.manager';
import { HighlightPickSettlementManager } from '../managers/highlight-pick-settlement.manager';
import type { HighlightModelAdmissionManager } from '../managers/highlight-model-admission.manager';
import { HighlightPickedCallManager } from '../managers/highlight-picked-call.manager';
import { HighlightPlatformPickManager } from '../managers/highlight-platform-pick.manager';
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
    costClass: ModelCostClass.CHEAP,
  },
  isPriced: true,
  isFallbackRate: false,
} as unknown as HighlightModelRate;

let config: Record<string, unknown>;
let harness: ReturnType<typeof highlightBillingHarness>;
let manager: HighlightPickedCallManager;
let budget: HighlightPlatformBudgetService;
let answers: Array<Response | Error | (() => Promise<Response>)>;
let dialled: Array<{ url: string; body: Record<string, unknown> }>;
let refusal: HighlightErrorCode | null;
let seesImages: boolean;
let rate: HighlightModelRate;

/** 10 input and 5 output tokens at 1 and 2 USD per million: 20 micro-USD. */
const chatReply = (content: string, extra: Record<string, unknown> = {}): Response =>
  Response.json({
    content,
    inputTokens: 10,
    outputTokens: 5,
    clamped: false,
    platformPaid: true,
    ...extra,
  });

const chatError = (status: number, code?: string): Response =>
  Response.json({ statusCode: status, message: 'x', ...(code ? { code } : {}) }, { status });

function request(
  overrides: Partial<HighlightPickedModelRequest<{ score: number }>> = {},
): HighlightPickedModelRequest<{ score: number }> {
  return {
    requestId: 'hlm:job1:model:0:batch:0:0',
    jobId: 'job1',
    userId: 'user1',
    stage: HighlightStage.JUDGE,
    prompt: { system: 'judge', user: 'candidates' },
    images: [{ base64: '/9j/4AAQSkZJRg==' }],
    schema: z.object({ score: z.number() }),
    maxOutputTokens: 1000,
    signal: new AbortController().signal,
    position: 0,
    provider: 'ANTHROPIC',
    model: 'claude-small',
    ...overrides,
  };
}

const costs = (): Array<Record<string, unknown>> => harness.db.providerCosts.rows;

beforeEach(() => {
  harness = highlightBillingHarness();
  harness.db.addJob({ planSlug: 'free', approvedMaxMicroUsd: 0n });
  config = { platformDailyBudgetMicroUsd: 20_000_000 };
  answers = [];
  dialled = [];
  refusal = null;
  seesImages = true;
  rate = RATE;
  vi.stubGlobal('fetch', async (url: string, init: { body?: string }) => {
    dialled.push({ url, body: JSON.parse(init.body ?? '{}') as Record<string, unknown> });
    const next = answers.shift() ?? new Error('no scripted answer');
    if (next instanceof Error) throw next;
    return typeof next === 'function' ? next() : next;
  });
  const calls = new HighlightModelCallRepository(harness.db.asPrisma());
  const pricing = { rateFor: async () => rate, maxCallMicroUsd: highlightCallMaxMicroUsd };
  const admission = {
    admit: async (
      _userId: string,
      picks: Array<{ provider: string; model: string }>,
    ): Promise<HighlightModelAdmissionView[]> =>
      picks.map((pick) => ({ ...pick, supportsVision: seesImages, refusal })),
  } as unknown as HighlightModelAdmissionManager;
  budget = new HighlightPlatformBudgetService(
    new HighlightPlatformBudgetRepository(harness.db.asPrisma()),
    { active: async () => ({ version: 1, config }) } as never,
  );
  const chat = new HighlightChatGenerateClient();
  const absorbed = new HighlightAbsorbedCostManager(calls, budget);
  const platformPicks = new HighlightPlatformPickManager(
    calls,
    chat,
    admission,
    budget,
    absorbed,
    pricing,
  );
  manager = new HighlightPickedCallManager(
    calls,
    chat,
    platformPicks,
    absorbed,
    new HighlightPickSettlementManager(calls, chat, absorbed, harness.billing),
    harness.billing,
    pricing,
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('a Free job: ClawAI pays its picks through chat', () => {
  it('asks chat with platformPaid for any provider, and takes nothing from the user', async () => {
    answers = [chatReply('{"score": 7}')];

    const result = await manager.invoke(request());

    expect(result).toMatchObject({
      kind: HighlightModelResultKind.OK,
      value: { score: 7 },
      chargedMicroUsd: 0n,
      costMicroUsd: 0n,
    });
    expect(dialled).toEqual([
      expect.objectContaining({ url: 'http://chat.test/api/v1/internal/chat/generate' }),
    ]);
    expect(dialled[0]?.body).toMatchObject({
      platformPaid: true,
      surface: 'HIGHLIGHT_MODELS',
      requestId: 'hlm:job1:model:0:batch:0:0',
      provider: 'ANTHROPIC',
      model: 'claude-small',
      maxTokens: 1000,
    });
    expect(harness.db.reservations.rows).toHaveLength(0);
    expect(harness.db.job()['chargedMicroUsd']).toBe(0n);
    expect(harness.db.charges.rows).toHaveLength(0);
    // Chat names no cost: live prices the reported tokens itself, in the Free bucket.
    expect(costs()).toEqual([
      expect.objectContaining({
        jobId: 'job1',
        stage: 'JUDGE',
        provider: 'ANTHROPIC',
        model: 'claude-small',
        costMicroUsd: 20n,
        succeeded: true,
        freeJob: true,
      }),
    ]);
    expect(harness.db.modelCalls.rows).toEqual([
      expect.objectContaining({ chargedMicroUsd: 0n, costDisclosed: true }),
    ]);
  });

  it('counts the call’s maximum against the Free cap while it is still running', async () => {
    let duringTheCall: unknown;
    answers = [
      async () => {
        duringTheCall = costs()[0]?.['costMicroUsd'];
        return chatReply('{"score": 1}');
      },
    ];
    await manager.invoke(request());
    const maximum = highlightCallMaxMicroUsd(rate, {
      promptChars: 'judge'.length + 'candidates'.length + 1,
      imageCount: 1,
      maxOutputTokens: 1000,
    });
    expect(duringTheCall).toBe(maximum);
    expect(costs()[0]?.['costMicroUsd']).toBe(20n);
  });

  it('reserves a Pro pick’s thinking room and counts the thinking chat reports, once', async () => {
    let duringTheCall: unknown;
    answers = [
      async () => {
        duringTheCall = costs()[0]?.['costMicroUsd'];
        return chatReply('{"score": 1}', { unreportedOutputTokens: 1000 });
      },
    ];

    await manager.invoke(request({ provider: 'GEMINI', model: 'gemini-3.1-pro-preview' }));

    // chat sends the same room (the shared table), so the reservation must hold it too.
    expect(duringTheCall).toBe(
      highlightCallMaxMicroUsd(rate, {
        promptChars: 'judge'.length + 'candidates'.length + 1,
        imageCount: 1,
        maxOutputTokens: 1000 + 2048,
      }),
    );
    // 10 x 1 + (5 + 1000) x 2 micro-USD a token.
    expect(costs()).toEqual([
      expect.objectContaining({ costMicroUsd: 2020n, outputTokens: 1005, freeJob: true }),
    ]);
    // The pick record keeps the visible count; the user is charged nothing.
    expect(harness.db.modelCalls.rows[0]).toMatchObject({ outputTokens: 5, chargedMicroUsd: 0n });
    expect(harness.db.job()['chargedMicroUsd']).toBe(0n);
  });

  it('records an unreported usage as an unknown cost, never zero', async () => {
    answers = [chatReply('{"score": 1}', { inputTokens: undefined, outputTokens: undefined })];
    await manager.invoke(request());
    expect(costs()[0]).toMatchObject({ costMicroUsd: null });
  });

  it('treats a 200 without platformPaid as a broken contract: unknown cost, no result', async () => {
    answers = [Response.json({ content: '{"score": 9}', inputTokens: 1, outputTokens: 1 })];
    await expect(manager.invoke(request())).resolves.toMatchObject({
      kind: HighlightModelResultKind.TRANSIENT,
    });
    expect(costs()[0]).toMatchObject({ costMicroUsd: null, succeeded: false });
    expect(harness.db.modelCalls.rows).toHaveLength(0);
  });

  it('replays an answered call without dialling or paying again', async () => {
    answers = [chatReply('{"score": 7}')];
    await manager.invoke(request());

    const again = await manager.invoke(request());

    expect(again).toMatchObject({ kind: HighlightModelResultKind.OK, replayed: true });
    expect(dialled).toHaveLength(1);
    expect(costs()).toHaveLength(1);
  });

  it('stops at the Free daily cap, 5 USD while the policy sets none, without dialling', async () => {
    harness.db.providerCosts.insert({
      idempotencyKey: 'earlier',
      costMicroUsd: 5_000_000n,
      freeJob: true,
    });

    await expect(manager.invoke(request())).resolves.toEqual({
      kind: HighlightModelResultKind.TRANSIENT,
      errorCode: HighlightErrorCode.HIGHLIGHT_CAPACITY,
    });
    expect(dialled).toHaveLength(0);
  });

  it('uses the administrator’s Free cap', async () => {
    config['platformFreeDailyBudgetMicroUsd'] = 100;
    await expect(manager.invoke(request())).resolves.toMatchObject({
      errorCode: HighlightErrorCode.HIGHLIGHT_CAPACITY,
    });
    expect(dialled).toHaveLength(0);
  });

  // ADR-255: only a refusal that is the model's own (it is gone, the prompt does not fit it) says
  // "the pick failed" and lets the gateway replace it; a plan refusal never does.
  it.each([
    ['HIGHLIGHT_MODEL_NOT_ALLOWED', 403, 'HIGHLIGHT_MODEL_NOT_ALLOWED', undefined],
    ['PLAN_TRIAL_EXPIRED', 403, 'HIGHLIGHT_MODEL_NOT_ALLOWED', undefined],
    ['HIGHLIGHT_MODEL_NOT_PRICED', 403, 'HIGHLIGHT_MODEL_NOT_PRICED', undefined],
    ['HIGHLIGHT_MODEL_NOT_VISION', 422, 'HIGHLIGHT_MODEL_NOT_VISION', undefined],
    [
      'PROVIDER_MODEL_UNAVAILABLE',
      404,
      'HIGHLIGHT_MODEL_UNAVAILABLE',
      'PROVIDER_MODEL_UNAVAILABLE',
    ],
    [
      'PROVIDER_REQUEST_TOO_LARGE',
      413,
      'HIGHLIGHT_MODEL_UNAVAILABLE',
      'PROVIDER_REQUEST_TOO_LARGE',
    ],
  ])('refuses the pick on chat’s %s and counts nothing', async (code, status, errorCode, fault) => {
    answers = [chatError(status, code)];

    await expect(manager.invoke(request())).resolves.toEqual({
      kind: HighlightModelResultKind.REFUSED,
      errorCode,
      ...(fault === undefined ? {} : { pickFault: fault }),
    });
    expect(costs()[0]).toMatchObject({ costMicroUsd: 0n });
  });

  it.each([
    // An older chat refuses the unknown field: nothing was dialled or billed.
    ['VALIDATION_FAILED', 400, 0n, undefined],
    ['CLOUD_PROVIDER_UNAVAILABLE', 400, 0n, 'CLOUD_PROVIDER_UNAVAILABLE'],
    ['CLOUD_PROVIDER_REQUEST_FAILED', 400, 0n, 'CLOUD_PROVIDER_REQUEST_FAILED'],
    ['MISSING_PROVIDER_API_KEY', 400, 0n, undefined],
    ['PROVIDER_CREDIT_EXHAUSTED', 503, 0n, 'PROVIDER_CREDIT_EXHAUSTED'],
    // A provider's 5xx keeps chat's code on the unknown outcome: it is the pick's fault (ADR-255).
    ['CLOUD_PROVIDER_ERROR', 502, null, 'CLOUD_PROVIDER_ERROR'],
    [undefined, 500, null, undefined],
  ])('retries later on %s and never pauses the job', async (code, status, cost, fault) => {
    answers = [chatError(status, code)];

    await expect(manager.invoke(request())).resolves.toEqual({
      kind: HighlightModelResultKind.TRANSIENT,
      errorCode: HighlightErrorCode.HIGHLIGHT_MODEL_UNAVAILABLE,
      ...(fault === undefined ? {} : { pickFault: fault }),
    });
    expect(costs()[0]).toMatchObject({ costMicroUsd: cost });
    expect(harness.db.job()['chargedMicroUsd']).toBe(0n);
  });

  // ADR-250: an outage nobody was billed for uses up none of the three dials.
  it.each([
    ['chat could not ask about the user', () => chatError(503, 'ENTITLEMENTS_UNAVAILABLE')],
    ['chat cannot be reached', () => new TypeError('x', { cause: { code: 'ECONNREFUSED' } })],
  ])('keeps no row and no dial when %s', async (_label, answer) => {
    answers = [answer(), answer(), answer(), answer(), chatReply('{"score": 1}')];
    for (let attempt = 0; attempt < 4; attempt += 1) {
      await expect(manager.invoke(request())).resolves.toMatchObject({
        kind: HighlightModelResultKind.TRANSIENT,
      });
    }

    await expect(manager.invoke(request())).resolves.toMatchObject({ kind: 'OK' });
    expect(costs()).toHaveLength(1);
  });

  // The provider may have billed an empty answer: unknown, never zero; asked once more.
  it('treats an empty or blocked answer as unusable and books it as unpaid platform cost', async () => {
    answers = [
      chatError(400, 'CLOUD_PROVIDER_EMPTY_RESPONSE'),
      chatError(400, 'CLOUD_PROVIDER_EMPTY_RESPONSE'),
    ];

    await expect(manager.invoke(request())).resolves.toMatchObject({
      kind: HighlightModelResultKind.INVALID_REPLY,
    });

    expect(dialled).toHaveLength(2);
    expect(costs()).toEqual([
      expect.objectContaining({ costMicroUsd: null, unusableReply: true, freeJob: true }),
      expect.objectContaining({ costMicroUsd: null, unusableReply: true, freeJob: true }),
    ]);
  });

  it('stops calling a Free pick that keeps answering unusably', async () => {
    for (let index = 0; index < 4; index += 1) {
      answers = [chatReply('no'), chatReply('no')];
      await manager.invoke(request({ requestId: `hlm:job1:model:0:batch:${String(index)}:0` }));
    }

    expect(dialled).toHaveLength(4);
    expect(costs().filter((row) => row['unusableReply'] === true)).toHaveLength(4);
  });

  it('dials one request id at most three times, whatever asks again', async () => {
    answers = [new Error('timeout'), new Error('timeout'), new Error('timeout')];
    for (let attempt = 0; attempt < 3; attempt += 1) await manager.invoke(request());

    const fourth = await manager.invoke(request());

    expect(fourth).toMatchObject({ kind: HighlightModelResultKind.REFUSED });
    expect(dialled).toHaveLength(3);
  });

  it('asks once more for an unreadable reply, then gives up; both calls are platform costs', async () => {
    answers = [chatReply('not json'), chatReply('still not')];

    await expect(manager.invoke(request())).resolves.toMatchObject({
      kind: HighlightModelResultKind.INVALID_REPLY,
    });
    expect(dialled.map((call) => call.body['requestId'])).toEqual([
      'hlm:job1:model:0:batch:0:0',
      'hlm:job1:model:0:batch:0:0:repair',
    ]);
    expect(costs()).toHaveLength(2);
    expect(harness.db.job()['chargedMicroUsd']).toBe(0n);
  });

  it('checks the pick again at call time, before reserving or dialling', async () => {
    refusal = HighlightErrorCode.HIGHLIGHT_MODEL_NOT_ALLOWED;

    await expect(manager.invoke(request())).resolves.toEqual({
      kind: HighlightModelResultKind.REFUSED,
      errorCode: HighlightErrorCode.HIGHLIGHT_MODEL_NOT_ALLOWED,
    });
    expect(dialled).toHaveLength(0);
    expect(costs()).toHaveLength(0);
  });

  it('never sends pictures to a pick that cannot read them', async () => {
    seesImages = false;

    await expect(manager.invoke(request())).resolves.toMatchObject({
      errorCode: HighlightErrorCode.HIGHLIGHT_MODEL_NOT_VISION,
    });
    expect(dialled).toHaveLength(0);
  });

  it('refuses a pick with only a stand-in price, so the cap is never blind', async () => {
    rate = { ...RATE, isFallbackRate: true };
    await expect(manager.invoke(request())).resolves.toMatchObject({
      errorCode: HighlightErrorCode.HIGHLIGHT_MODEL_NOT_PRICED,
    });
    expect(dialled).toHaveLength(0);
  });
});

describe('a paid job is billed as before', () => {
  it('goes to chat as HIGHLIGHT_MODELS, reserving and counting against the approved maximum', async () => {
    harness.db.setJob({ planSlug: 'pro', approvedMaxMicroUsd: 1_000_000n });
    answers = [
      Response.json({ content: '{"score": 3}', inputTokens: 10, outputTokens: 5, costMicroUsd: 9 }),
    ];

    await expect(manager.invoke(request())).resolves.toMatchObject({
      kind: HighlightModelResultKind.OK,
      chargedMicroUsd: 9n,
    });

    expect(dialled[0]?.url).toBe('http://chat.test/api/v1/internal/chat/generate');
    expect(dialled[0]?.body).toMatchObject({ surface: 'HIGHLIGHT_MODELS', userId: 'user1' });
    expect(dialled[0]?.body).not.toHaveProperty('platformPaid');
    expect(harness.db.job()['chargedMicroUsd']).toBe(9n);
    expect(harness.db.reservations.rows).toHaveLength(1);
    expect(costs()).toHaveLength(0);
  });
});
