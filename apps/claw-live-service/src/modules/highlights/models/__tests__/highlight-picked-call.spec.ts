import { HighlightErrorCode, ModelCostClass, PaygSurface } from '@claw/shared-types';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import { highlightBillingHarness } from '../../billing/__tests__/helpers/highlight-billing-harness.helper';
import { highlightCallMaxMicroUsd } from '../../billing/utilities/highlight-call-cost.utility';
import { HighlightModelResultKind } from '../../contracts/enums/highlight-model-result-kind.enum';
import type { HighlightPickedModelRequest } from '../../contracts/types/highlight-model.types';
import { HighlightChatGenerateClient } from '../clients/highlight-chat-generate.client';
import { HighlightAbsorbedCostManager } from '../managers/highlight-absorbed-cost.manager';
import { HighlightPickSettlementManager } from '../managers/highlight-pick-settlement.manager';
import { HighlightPickedCallManager } from '../managers/highlight-picked-call.manager';
import type { HighlightPlatformPickManager } from '../managers/highlight-platform-pick.manager';
import { HighlightModelCallRepository } from '../repositories/highlight-model-call.repository';
import { HighlightPlatformBudgetRepository } from '../repositories/highlight-platform-budget.repository';
import { HighlightPlatformBudgetService } from '../services/highlight-platform-budget.service';
import type { HighlightModelRate } from '../../contracts/types/highlight-pricing.types';
import { passThroughPickLease } from '../../tokens/__tests__/support/highlight-pick-lease.fake';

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

const SCHEMA = z.object({ score: z.number().int() });

type ChatAnswer = Response | Error;

let harness: ReturnType<typeof highlightBillingHarness>;
let answers: ChatAnswer[];
let sent: Array<{ url: string; body: Record<string, unknown> }>;
let rate: HighlightModelRate | null;
let manager: HighlightPickedCallManager;

const reply = (content: string, extra: Record<string, unknown> = {}): Response =>
  Response.json({ content, inputTokens: 10, outputTokens: 5, clamped: false, ...extra });
const refusal = (status: number, code?: string): Response =>
  Response.json({ statusCode: status, message: 'no', ...(code ? { code } : {}) }, { status });

function request(
  overrides: Partial<HighlightPickedModelRequest<{ score: number }>> = {},
): HighlightPickedModelRequest<{ score: number }> {
  return {
    requestId: 'hlm:job1:model:0:batch:0:0',
    jobId: 'job1',
    userId: 'user1',
    stage: 'JUDGE',
    prompt: { system: 'judge', user: 'candidates' },
    images: [{ base64: '/9j/4AAQSkZJRg==' }],
    schema: SCHEMA,
    maxOutputTokens: 1000,
    signal: new AbortController().signal,
    position: 0,
    provider: 'GEMINI',
    model: 'gemini-x',
    ...overrides,
  } as HighlightPickedModelRequest<{ score: number }>;
}

const charged = (): bigint => harness.db.job()['chargedMicroUsd'] as bigint;

beforeEach(() => {
  harness = highlightBillingHarness();
  harness.db.addJob({ approvedMaxMicroUsd: 1_000_000n });
  answers = [];
  sent = [];
  rate = RATE;
  vi.stubGlobal('fetch', async (url: string, init: { body: string }) => {
    sent.push({ url, body: JSON.parse(init.body) as Record<string, unknown> });
    const next = answers.shift() ?? new Error('no scripted answer');
    if (next instanceof Error) throw next;
    return next;
  });
  const calls = new HighlightModelCallRepository(harness.db.asPrisma());
  const chat = new HighlightChatGenerateClient();
  const absorbed = new HighlightAbsorbedCostManager(
    calls,
    new HighlightPlatformBudgetService(
      new HighlightPlatformBudgetRepository(harness.db.asPrisma()),
      {
        active: async () => ({
          version: 1,
          config: { platformDailyBudgetMicroUsd: 20_000_000 },
        }),
      } as never,
    ),
  );
  manager = new HighlightPickedCallManager(
    calls,
    chat,
    // Never reached here: these jobs are billed to the user.
    {} as HighlightPlatformPickManager,
    absorbed,
    new HighlightPickSettlementManager(calls, chat, absorbed, harness.billing),
    harness.billing,
    { rateFor: async () => rate, maxCallMicroUsd: highlightCallMaxMicroUsd },
    passThroughPickLease,
  );
});

// The replies below name no `settlement`: a chat that charged inside generate. Caller-settled
// replies, which is what chat answers now, are covered by highlight-unusable-reply-money.spec.ts.

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('invokePicked: billing through chat as HIGHLIGHT_MODELS', () => {
  it('sends the surface, the request id and the images, records and settles the disclosed cost', async () => {
    answers = [reply('```json\n{"score": 7}\n```', { costMicroUsd: 42 })];
    const result = await manager.invoke(request());
    expect(result).toMatchObject({
      kind: HighlightModelResultKind.OK,
      value: { score: 7 },
      costMicroUsd: 42n,
      chargedMicroUsd: 42n,
      replayed: false,
    });
    expect(sent[0]?.url).toBe('http://chat.test/api/v1/internal/chat/generate');
    expect(sent[0]?.body).toEqual({
      userId: 'user1',
      requestId: 'hlm:job1:model:0:batch:0:0',
      surface: PaygSurface.HIGHLIGHT_MODELS,
      provider: 'GEMINI',
      model: 'gemini-x',
      systemPrompt: 'judge',
      userPrompt: 'candidates',
      maxTokens: 1000,
      thinking: false,
      workflow: 'highlight_judge',
      settlement: 'CALLER',
      images: [{ base64: '/9j/4AAQSkZJRg==' }],
    });
    expect(harness.db.modelCalls.rows).toHaveLength(1);
    expect(charged()).toBe(42n);
  });

  it('counts an undisclosed cost at the reserved maximum and says so on the record', async () => {
    answers = [reply('{"score": 1}')];
    const result = await manager.invoke(request());
    const maximum = highlightCallMaxMicroUsd(RATE, {
      promptChars: 'judge'.length + 'candidates'.length + 1,
      imageCount: 1,
      maxOutputTokens: 1000,
    });
    expect(result).toMatchObject({ costMicroUsd: null, chargedMicroUsd: maximum });
    expect(harness.db.modelCalls.rows[0]).toMatchObject({
      chargedMicroUsd: maximum,
      costDisclosed: false,
    });
    expect(charged()).toBe(maximum);
  });

  it('reserves the thinking room of a pick that cannot turn thinking off (ADR-357)', async () => {
    answers = [reply('{"score": 1}')];
    const result = await manager.invoke(request({ model: 'gemini-3.1-pro-preview' }));
    expect(result).toMatchObject({
      chargedMicroUsd: highlightCallMaxMicroUsd(RATE, {
        promptChars: 'judge'.length + 'candidates'.length + 1,
        imageCount: 1,
        maxOutputTokens: 1000 + 2048,
      }),
    });
    // chat adds the room itself: it is told the answer budget.
    expect(sent[0]?.body).toMatchObject({ maxTokens: 1000 });
  });

  it('a replay after finalize calls nothing and adds nothing', async () => {
    answers = [reply('{"score": 7}', { costMicroUsd: 42 })];
    await manager.invoke(request());
    const again = await manager.invoke(request());
    expect(again).toMatchObject({ replayed: true, chargedMicroUsd: 42n, value: { score: 7 } });
    expect(sent).toHaveLength(1);
    expect(charged()).toBe(42n);
    expect(harness.db.reservations.rows).toHaveLength(1);
  });

  it('a replay after a released call dials again and is charged once', async () => {
    answers = [refusal(429, 'PROVIDER_RATE_LIMITED'), reply('{"score": 2}', { costMicroUsd: 9 })];
    await expect(manager.invoke(request())).resolves.toMatchObject({
      kind: HighlightModelResultKind.TRANSIENT,
    });
    expect(charged()).toBe(0n);
    await manager.invoke(request());
    await manager.invoke(request());
    expect(sent).toHaveLength(2);
    expect(charged()).toBe(9n);
    expect(harness.db.modelCalls.rows).toHaveLength(1);
  });

  it('refuses a stored record that no longer matches the schema', async () => {
    answers = [reply('{"score": 7}')];
    await manager.invoke(request());
    const stale = request({ schema: z.object({ other: z.string() }) as never });
    await expect(manager.invoke(stale)).resolves.toMatchObject({
      kind: HighlightModelResultKind.INVALID_REPLY,
    });
    expect(sent).toHaveLength(1);
  });

  it('refuses to replay a record under another pick', async () => {
    answers = [reply('{"score": 7}')];
    await manager.invoke(request());
    await expect(manager.invoke(request({ model: 'other' }))).rejects.toThrow(
      'HIGHLIGHT_INVALID_STATE',
    );
  });

  it('asks once more for an unreadable reply, with its own chat id; what chat charged is counted', async () => {
    answers = [reply('not json', { costMicroUsd: 5 }), reply('{"score": 3}', { costMicroUsd: 6 })];
    const result = await manager.invoke(request());
    expect(result).toMatchObject({ kind: HighlightModelResultKind.OK, chargedMicroUsd: 6n });
    expect(sent.map((call) => call.body['requestId'])).toEqual([
      'hlm:job1:model:0:batch:0:0',
      'hlm:job1:model:0:batch:0:0:repair',
    ]);
    expect(sent[1]?.body['userPrompt']).toContain('could not be read');
    expect(charged()).toBe(11n);
  });

  it('gives up after one repair', async () => {
    answers = [reply('no', { costMicroUsd: 5 }), reply('{"score":"x"}', { costMicroUsd: 5 })];
    await expect(manager.invoke(request())).resolves.toEqual({
      kind: HighlightModelResultKind.INVALID_REPLY,
      errorCode: HighlightErrorCode.HIGHLIGHT_MODEL_REPLY_INVALID,
      // The pick itself failed, so the gateway may replace it (ADR-255).
      pickFault: 'HIGHLIGHT_MODEL_REPLY_INVALID',
    });
    expect(harness.db.modelCalls.rows).toHaveLength(0);
    expect(charged()).toBe(10n);
  });

  it('pauses instead of repairing a reply the balance cut short', async () => {
    answers = [reply('{"sco', { clamped: true, costMicroUsd: 5 })];
    await expect(manager.invoke(request())).resolves.toEqual({
      kind: HighlightModelResultKind.PAUSED,
      reason: 'CREDITS',
    });
    expect(sent).toHaveLength(1);
  });

  it.each([
    [402, 'PAYG_CREDIT_EXHAUSTED', { kind: 'PAUSED', reason: 'CREDITS' }],
    // ADR-257: a token window has its own reason; the wallet keeps CREDITS.
    [429, 'QUOTA_DAILY_EXCEEDED', { kind: 'PAUSED', reason: 'TOKENS' }],
    [429, 'QUOTA_MONTHLY_EXCEEDED', { kind: 'PAUSED', reason: 'TOKENS' }],
    [403, 'MODEL_NOT_ALLOWED_FOR_PLAN', { errorCode: 'HIGHLIGHT_MODEL_NOT_ALLOWED' }],
    [403, 'HIGHLIGHT_MODEL_NOT_PRICED', { errorCode: 'HIGHLIGHT_MODEL_NOT_PRICED' }],
    [422, 'HIGHLIGHT_MODEL_NOT_VISION', { errorCode: 'HIGHLIGHT_MODEL_NOT_VISION' }],
    [503, 'PROVIDER_CREDIT_EXHAUSTED', { errorCode: 'HIGHLIGHT_MODEL_UNAVAILABLE' }],
  ])('a %i %s refusal costs nothing', async (status, code, expected) => {
    answers = [refusal(status, code)];
    await expect(manager.invoke(request())).resolves.toMatchObject(expected);
    expect(charged()).toBe(0n);
    expect(sent).toHaveLength(1);
  });

  // chat answers 402 for two things that are ours, not the user's: auth could not price or check
  // the call, or we never published the model's price. A pause would be failed later as "never
  // resumed" and counted against the user's month.
  it.each([
    ['PAYG_PRICING_UNAVAILABLE', 'TRANSIENT', 'HIGHLIGHT_BILLING_UNAVAILABLE'],
    ['PAYG_MODEL_UNPRICED', 'REFUSED', 'HIGHLIGHT_MODEL_NOT_PRICED'],
  ])('never pauses the job for our own 402 %s', async (code, kind, errorCode) => {
    answers = [refusal(402, code)];

    await expect(manager.invoke(request())).resolves.toEqual({ kind, errorCode });

    expect(charged()).toBe(0n);
    expect(sent).toHaveLength(1);
  });

  // ADR-250: chat charges only when live says so, so no unanswered call is ever charged.
  it.each([
    ['a server error', () => refusal(502)],
    ['a timeout', () => new Error('timed out')],
    ['an unreadable 200', () => Response.json({ nope: true })],
  ])('charges the user nothing after %s, and keeps the platform cost', async (_label, answer) => {
    answers = [answer()];
    await expect(manager.invoke(request())).resolves.toMatchObject({
      kind: HighlightModelResultKind.TRANSIENT,
    });
    expect(charged()).toBe(0n);
    expect(harness.db.providerCosts.rows).toEqual([
      expect.objectContaining({ costMicroUsd: null, absorbedUserId: 'user1' }),
    ]);
  });

  it('counts nothing when the request never left', async () => {
    answers = [new TypeError('fetch failed', { cause: { code: 'ECONNREFUSED' } })];
    await manager.invoke(request());
    expect(charged()).toBe(0n);
  });

  it('pauses at the approved cap without calling chat', async () => {
    harness.db.setJob({ approvedMaxMicroUsd: 10n });
    await expect(manager.invoke(request())).resolves.toEqual({
      kind: HighlightModelResultKind.PAUSED,
      reason: 'APPROVED_CAP',
    });
    expect(sent).toHaveLength(0);
  });

  it('refuses a pick with only a stand-in price, and retries when prices cannot be read', async () => {
    rate = { ...RATE, isFallbackRate: true };
    await expect(manager.invoke(request())).resolves.toMatchObject({
      kind: HighlightModelResultKind.REFUSED,
      errorCode: 'HIGHLIGHT_MODEL_NOT_PRICED',
    });
    rate = null;
    await expect(manager.invoke(request())).resolves.toMatchObject({
      kind: HighlightModelResultKind.TRANSIENT,
    });
    expect(harness.db.reservations.rows).toHaveLength(0);
  });

  it.each([
    ['17 images', { images: Array.from({ length: 17 }, () => ({ base64: '/9j/AAAA' })) }],
    ['an image over 300 KB', { images: [{ base64: `/9j/${'A'.repeat(409_600)}` }] }],
    ['a PNG', { images: [{ base64: 'iVBORw0KGgo=' }] }],
    ['an oversized prompt', { prompt: { system: 's', user: 'x'.repeat(200_001) } }],
    ['a long request id', { requestId: 'x'.repeat(121) }],
  ])('rejects %s before any money moves', async (_label, overrides) => {
    await expect(manager.invoke(request(overrides))).rejects.toThrow(RangeError);
    expect(harness.db.reservations.rows).toHaveLength(0);
    expect(sent).toHaveLength(0);
  });
});
