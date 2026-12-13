// Platform accounting of Gemini's hidden thinking (ADR-250 amendment, 2026-12-01). Google bills
// thinking as output and reports it only in `total_tokens`. Every platform-paid call must count it,
// once, in its cost row and daily budget, and must give a thinking model room to answer.

import { passthroughPlatformCharge } from '../../billing/__tests__/helpers/passthrough-platform-charge.helper';
import { type HighlightPolicyConfig, HighlightStage, ModelCostClass } from '@claw/shared-types';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import { FakeHighlightMoneyDb } from '../../billing/__tests__/helpers/fake-highlight-money-db.helper';
import { highlightCallMaxMicroUsd } from '../../billing/utilities/highlight-call-cost.utility';
import { HighlightModelResultKind } from '../../contracts/enums/highlight-model-result-kind.enum';
import { HighlightPlatformChain } from '../../contracts/enums/highlight-platform-chain.enum';
import type { HighlightPlatformModelRequest } from '../../contracts/types/highlight-model.types';
import type { HighlightModelRate } from '../../contracts/types/highlight-pricing.types';
import { HighlightPlatformModelClient } from '../clients/highlight-platform-model.client';
import { HighlightPlatformCallManager } from '../managers/highlight-platform-call.manager';
import { HighlightModelCallRepository } from '../repositories/highlight-model-call.repository';
import { HighlightPlatformBudgetRepository } from '../repositories/highlight-platform-budget.repository';
import { HighlightPlatformBudgetService } from '../services/highlight-platform-budget.service';
import {
  GEMINI_LITE_REPLY,
  GEMINI_ONLY_THINKING_REPLY,
  GEMINI_PRO_CUT_OFF_REPLY,
} from './support/gemini-thinking-replies.fixture';

vi.mock('../../../../app/config/app.config', () => ({
  AppConfig: {
    get: () => ({
      CONNECTOR_SERVICE_URL: 'http://connector.test',
      INTER_SERVICE_AUTH_TOKEN: 'token',
    }),
  },
}));

// $2 in and $12 out a million, as gemini-3.1-pro-preview is published; reasoning priced as output.
const RATE = {
  rates: {
    inputPerMillionMicroUsd: 2_000_000,
    outputPerMillionMicroUsd: 12_000_000,
    cachedInputPerMillionMicroUsd: null,
    cacheWritePerMillionMicroUsd: null,
    reasoningPerMillionMicroUsd: 12_000_000,
    costClass: ModelCostClass.PREMIUM,
  },
  isPriced: true,
  isFallbackRate: false,
} as unknown as HighlightModelRate;

function policy(connector: string, model: string): HighlightPolicyConfig {
  const chain = [{ connector, model, style: 'OPENAI_COMPAT' }];
  return {
    platformDailyBudgetMicroUsd: 10_000_000,
    platformModelChains: { vision: chain, text: chain },
  } as unknown as HighlightPolicyConfig;
}

function request(config: HighlightPolicyConfig): HighlightPlatformModelRequest<{ title: string }> {
  return {
    requestId: 'hlm:job1:identify:0',
    jobId: 'job1',
    userId: 'user1',
    stage: HighlightStage.RESEARCH,
    prompt: { system: 'identify', user: 'speech' },
    images: [],
    schema: z.object({ title: z.string() }),
    maxOutputTokens: 1536,
    signal: new AbortController().signal,
    chain: HighlightPlatformChain.TEXT,
    policy: config,
  };
}

describe('a platform call to a thinking model', () => {
  let db: FakeHighlightMoneyDb;
  let answers: unknown[];
  let dialled: Array<Record<string, unknown>>;
  let reserved: bigint[];
  let manager: HighlightPlatformCallManager;
  let config: HighlightPolicyConfig;

  beforeEach(() => {
    db = new FakeHighlightMoneyDb();
    answers = [];
    dialled = [];
    reserved = [];
    config = policy('GEMINI', 'gemini-3.1-pro-preview');
    vi.stubGlobal('fetch', async (url: string, init: { body?: string }) => {
      if (url.includes('/connectors/config')) {
        return Response.json({ apiKey: 'key', baseUrl: 'https://provider.test/v1beta' });
      }
      reserved.push(db.providerCosts.rows.at(-1)?.['costMicroUsd'] as bigint);
      dialled.push(JSON.parse(init.body ?? '{}') as Record<string, unknown>);
      return Response.json(answers.shift() ?? {});
    });
    manager = new HighlightPlatformCallManager(
      new HighlightModelCallRepository(db.asPrisma()),
      new HighlightPlatformModelClient(),
      new HighlightPlatformBudgetService(new HighlightPlatformBudgetRepository(db.asPrisma()), {
        active: async () => ({ version: 1, config }),
      } as never),
      { rateFor: async () => RATE, maxCallMicroUsd: highlightCallMaxMicroUsd },
      passthroughPlatformCharge(),
    );
  });

  afterEach(() => vi.unstubAllGlobals());

  it('sends a Pro model low thinking and room above the answer, and reserves for both', async () => {
    answers = [GEMINI_PRO_CUT_OFF_REPLY];

    await manager.invoke(request(config));

    expect(dialled[0]).toMatchObject({ reasoning_effort: 'low', max_tokens: 1536 + 2048 });
    const promptChars = 'identify'.length + 'speech'.length + 1;
    expect(reserved[0]).toBe(
      highlightCallMaxMicroUsd(RATE, { promptChars, imageCount: 0, maxOutputTokens: 3584 }),
    );
  });

  it('counts the hidden thinking in the cost and the day, once', async () => {
    answers = [GEMINI_PRO_CUT_OFF_REPLY];

    await manager.invoke(request(config));

    // 2171 x $2 + (175 + 1357) x $12 a million.
    expect(db.providerCosts.rows).toHaveLength(1);
    expect(db.providerCosts.rows[0]).toMatchObject({
      costMicroUsd: 22_726n,
      inputTokens: 2171,
      outputTokens: 1532,
    });
  });

  it('prices a reply that was nothing but thinking, instead of calling its cost unknown', async () => {
    config = policy('GEMINI', 'gemini-3-flash-preview');
    answers = [GEMINI_ONLY_THINKING_REPLY];

    const result = await manager.invoke(request(config));

    expect(result.kind).toBe(HighlightModelResultKind.INVALID_REPLY);
    expect(dialled[0]).toMatchObject({ reasoning_effort: 'minimal', max_tokens: 1536 });
    // 2171 x $2 + 36 x $12 a million.
    expect(db.providerCosts.rows[0]).toMatchObject({ costMicroUsd: 4774n, outputTokens: 36 });
  });

  it('sends a lite model and another connector exactly what it sent before', async () => {
    config = policy('GEMINI', 'gemini-3.1-flash-lite');
    answers = [GEMINI_LITE_REPLY, GEMINI_LITE_REPLY];

    await manager.invoke(request(config));
    config = policy('OPENROUTER', 'google/gemini-3-flash-preview');
    await manager.invoke(request(config));

    for (const body of dialled) {
      expect(body).not.toHaveProperty('reasoning_effort');
      expect(body['max_tokens']).toBe(1536);
    }
    expect(db.providerCosts.rows[0]).toMatchObject({ outputTokens: 53 });
  });

  it('counts reasoning a provider already put in completion once, not twice', async () => {
    config = policy('OPENROUTER', 'some/reasoner');
    answers = [
      {
        choices: [{ message: { content: '{"title":"x"}' } }],
        usage: {
          prompt_tokens: 100,
          completion_tokens: 900,
          total_tokens: 1000,
          completion_tokens_details: { reasoning_tokens: 700 },
        },
      },
    ];

    await manager.invoke(request(config));

    expect(db.providerCosts.rows[0]).toMatchObject({
      costMicroUsd: 11_000n,
      outputTokens: 900,
    });
  });
});
