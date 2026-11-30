// Owner decision 2026-11-30: ClawAI pays the judge and clip-copy models of a Free job. Such a call
// never goes to chat (so no wallet and no daily token quota can stop it), is bounded by the
// platform daily budget, and never adds to what the user is shown as spent. A paid job's call is
// unchanged. Only the network is faked.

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
import { HighlightPlatformModelClient } from '../clients/highlight-platform-model.client';
import type { HighlightModelAdmissionManager } from '../managers/highlight-model-admission.manager';
import { HighlightPickedCallManager } from '../managers/highlight-picked-call.manager';
import { HighlightPlatformPickManager } from '../managers/highlight-platform-pick.manager';
import { HighlightModelCallRepository } from '../repositories/highlight-model-call.repository';
import { HighlightPlatformBudgetService } from '../services/highlight-platform-budget.service';

vi.mock('../../../../app/config/app.config', () => ({
  AppConfig: {
    get: () => ({
      CHAT_SERVICE_URL: 'http://chat.test',
      CONNECTOR_SERVICE_URL: 'http://connector.test',
      INTER_SERVICE_AUTH_TOKEN: 'token',
    }),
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

const CONFIG = {
  platformDailyBudgetMicroUsd: 1_000_000,
  platformModelChains: {
    vision: [{ connector: 'GEMINI', model: 'watcher', style: 'OPENAI_COMPAT' }],
    text: [{ connector: 'OLLAMA', model: 'writer', style: 'OLLAMA' }],
  },
};

let harness: ReturnType<typeof highlightBillingHarness>;
let manager: HighlightPickedCallManager;
let answers: Array<Response | Error>;
let dialled: Array<{ url: string; body: Record<string, unknown> }>;
let refusal: HighlightErrorCode | null;
let seesImages: boolean;

/** 10 input and 5 output tokens at 1 and 2 USD per million: 20 micro-USD. */
const provider = (content: string): Response =>
  Response.json({
    choices: [{ message: { content } }],
    usage: { prompt_tokens: 10, completion_tokens: 5 },
  });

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
    provider: 'GEMINI',
    model: 'gemini-x',
    ...overrides,
  };
}

const costs = (): Array<Record<string, unknown>> => harness.db.providerCosts.rows;

beforeEach(() => {
  harness = highlightBillingHarness();
  harness.db.addJob({ planSlug: 'free', approvedMaxMicroUsd: 0n });
  answers = [];
  dialled = [];
  refusal = null;
  seesImages = true;
  vi.stubGlobal('fetch', async (url: string, init: { body?: string }) => {
    if (url.includes('/connectors/config')) {
      return Response.json({ apiKey: 'platform-key', baseUrl: 'https://gemini.test/v1beta' });
    }
    dialled.push({ url, body: JSON.parse(init.body ?? '{}') as Record<string, unknown> });
    const next = answers.shift() ?? new Error('no scripted answer');
    if (next instanceof Error) throw next;
    return next;
  });
  const calls = new HighlightModelCallRepository(harness.db.asPrisma());
  const pricing = { rateFor: async () => RATE, maxCallMicroUsd: highlightCallMaxMicroUsd };
  const admission = {
    admit: async (
      _userId: string,
      picks: Array<{ provider: string; model: string }>,
    ): Promise<HighlightModelAdmissionView[]> =>
      picks.map((pick) => ({ ...pick, supportsVision: seesImages, refusal })),
  } as unknown as HighlightModelAdmissionManager;
  const platformPicks = new HighlightPlatformPickManager(
    calls,
    new HighlightPlatformModelClient(),
    admission,
    new HighlightPlatformBudgetService(calls),
    pricing,
    { active: async () => ({ version: 1, config: CONFIG }) } as never,
  );
  manager = new HighlightPickedCallManager(
    calls,
    new HighlightChatGenerateClient(),
    platformPicks,
    harness.billing,
    pricing,
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('a Free job: ClawAI pays its picks', () => {
  it('calls the provider with the platform key, never chat, and takes nothing from the user', async () => {
    answers = [provider('{"score": 7}')];

    const result = await manager.invoke(request());

    expect(result).toMatchObject({
      kind: HighlightModelResultKind.OK,
      value: { score: 7 },
      chargedMicroUsd: 0n,
    });
    expect(dialled.map((call) => call.url)).toEqual([
      'https://gemini.test/v1beta/openai/chat/completions',
    ]);
    expect(dialled[0]?.body).toMatchObject({ model: 'gemini-x', max_tokens: 1000 });
    expect(harness.db.reservations.rows).toHaveLength(0);
    expect(harness.db.job()['chargedMicroUsd']).toBe(0n);
    expect(harness.db.charges.rows).toHaveLength(0);
    expect(costs()).toEqual([
      expect.objectContaining({
        jobId: 'job1',
        stage: 'JUDGE',
        provider: 'GEMINI',
        model: 'gemini-x',
        costMicroUsd: 20n,
        succeeded: true,
      }),
    ]);
    expect(harness.db.modelCalls.rows).toEqual([
      expect.objectContaining({ chargedMicroUsd: 0n, costDisclosed: true }),
    ]);
  });

  it('uses the native style for a provider the policy calls that way', async () => {
    answers = [Response.json({ message: { content: '{"score": 1}' } })];

    await manager.invoke(request({ provider: 'OLLAMA', model: 'judge-cloud' }));

    expect(dialled[0]?.url).toMatch(/\/api\/chat$/u);
    // An unreported usage is an unknown cost, never zero.
    expect(costs()[0]).toMatchObject({ costMicroUsd: null });
  });

  it('replays an answered call without dialling or paying again', async () => {
    answers = [provider('{"score": 7}')];
    await manager.invoke(request());

    const again = await manager.invoke(request());

    expect(again).toMatchObject({ kind: HighlightModelResultKind.OK, replayed: true });
    expect(dialled).toHaveLength(1);
    expect(costs()).toHaveLength(1);
  });

  it('stops at the platform daily budget without dialling', async () => {
    harness.db.providerCosts.insert({ idempotencyKey: 'earlier', costMicroUsd: 1_000_000n });

    await expect(manager.invoke(request())).resolves.toEqual({
      kind: HighlightModelResultKind.TRANSIENT,
      errorCode: HighlightErrorCode.HIGHLIGHT_CAPACITY,
    });
    expect(dialled).toHaveLength(0);
  });

  it.each([
    [402, HighlightModelResultKind.TRANSIENT],
    [401, HighlightModelResultKind.TRANSIENT],
    [429, HighlightModelResultKind.TRANSIENT],
    [503, HighlightModelResultKind.TRANSIENT],
    [400, HighlightModelResultKind.REFUSED],
  ])('a provider %i never pauses the job', async (status, kind) => {
    answers = [new Response('{}', { status })];

    const result = await manager.invoke(request());

    expect(result).toEqual({ kind, errorCode: HighlightErrorCode.HIGHLIGHT_MODEL_UNAVAILABLE });
    expect(harness.db.job()['chargedMicroUsd']).toBe(0n);
  });

  it('dials one request id at most three times, whatever asks again', async () => {
    answers = [new Error('timeout'), new Error('timeout'), new Error('timeout')];
    for (let attempt = 0; attempt < 3; attempt += 1) await manager.invoke(request());

    const fourth = await manager.invoke(request());

    expect(fourth).toMatchObject({ kind: HighlightModelResultKind.REFUSED });
    expect(dialled).toHaveLength(3);
  });

  it('asks once more for an unreadable reply, then gives up; both calls are platform costs', async () => {
    answers = [provider('not json'), provider('still not')];

    await expect(manager.invoke(request())).resolves.toMatchObject({
      kind: HighlightModelResultKind.INVALID_REPLY,
    });
    expect(dialled).toHaveLength(2);
    expect(costs()).toHaveLength(2);
    expect(harness.db.job()['chargedMicroUsd']).toBe(0n);
  });

  it('checks the pick again at call time, as chat does for a paid job', async () => {
    refusal = HighlightErrorCode.HIGHLIGHT_MODEL_NOT_ALLOWED;

    await expect(manager.invoke(request())).resolves.toEqual({
      kind: HighlightModelResultKind.REFUSED,
      errorCode: HighlightErrorCode.HIGHLIGHT_MODEL_NOT_ALLOWED,
    });
    expect(dialled).toHaveLength(0);
  });

  it('never sends pictures to a pick that cannot read them', async () => {
    seesImages = false;

    await expect(manager.invoke(request())).resolves.toMatchObject({
      errorCode: HighlightErrorCode.HIGHLIGHT_MODEL_NOT_VISION,
    });
    expect(dialled).toHaveLength(0);
  });

  it('refuses a provider the platform has no way to call', async () => {
    await expect(
      manager.invoke(request({ provider: 'ANTHROPIC', model: 'claude-x' })),
    ).resolves.toMatchObject({ errorCode: HighlightErrorCode.HIGHLIGHT_MODEL_NOT_ALLOWED });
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
    expect(harness.db.job()['chargedMicroUsd']).toBe(9n);
    expect(harness.db.reservations.rows).toHaveLength(1);
    expect(costs()).toHaveLength(0);
  });
});
