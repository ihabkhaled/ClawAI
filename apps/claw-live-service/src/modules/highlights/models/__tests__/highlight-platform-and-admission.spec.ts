import { passthroughPlatformCharge } from '../../billing/__tests__/helpers/passthrough-platform-charge.helper';
import { type EntitlementsAdapter, EntitlementsRequestError } from '@claw/shared-entitlements';
import {
  type HighlightPolicyConfig,
  HighlightStage,
  ModelCostClass,
  PlanModelAccessMode,
} from '@claw/shared-types';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import { FakeHighlightMoneyDb } from '../../billing/__tests__/helpers/fake-highlight-money-db.helper';
import { highlightCallMaxMicroUsd } from '../../billing/utilities/highlight-call-cost.utility';
import { HighlightModelResultKind } from '../../contracts/enums/highlight-model-result-kind.enum';
import { HighlightPlatformChain } from '../../contracts/enums/highlight-platform-chain.enum';
import type { HighlightPlatformModelRequest } from '../../contracts/types/highlight-model.types';
import type { HighlightModelCatalogClient } from '../clients/highlight-model-catalog.client';
import { HighlightPlatformModelClient } from '../clients/highlight-platform-model.client';
import { HighlightModelAdmissionManager } from '../managers/highlight-model-admission.manager';
import { HighlightPlatformCallManager } from '../managers/highlight-platform-call.manager';
import { HighlightModelCallRepository } from '../repositories/highlight-model-call.repository';
import { HighlightPlatformBudgetRepository } from '../repositories/highlight-platform-budget.repository';
import { HighlightPlatformBudgetService } from '../services/highlight-platform-budget.service';
import type { HighlightModelRate } from '../../contracts/types/highlight-pricing.types';

vi.mock('../../../../app/config/app.config', () => ({
  AppConfig: {
    get: () => ({
      CONNECTOR_SERVICE_URL: 'http://connector.test',
      INTER_SERVICE_AUTH_TOKEN: 'token',
    }),
  },
}));

function priced(overrides: Partial<HighlightModelRate> = {}): HighlightModelRate {
  return {
    rates: {
      inputPerMillionMicroUsd: 1_000_000,
      outputPerMillionMicroUsd: 1_000_000,
      cachedInputPerMillionMicroUsd: null,
      cacheWritePerMillionMicroUsd: null,
      reasoningPerMillionMicroUsd: null,
      costClass: ModelCostClass.STANDARD,
    },
    isPriced: true,
    isFallbackRate: false,
    ...overrides,
  } as unknown as HighlightModelRate;
}

const POLICY = {
  platformDailyBudgetMicroUsd: 1_000_000,
  platformModelChains: {
    vision: [
      { connector: 'GEMINI', model: 'flash', style: 'OPENAI_COMPAT' },
      { connector: 'OLLAMA', model: 'gemma', style: 'OLLAMA' },
    ],
    text: [],
  },
} as unknown as HighlightPolicyConfig;

function platformRequest(): HighlightPlatformModelRequest<{ ok: boolean }> {
  return {
    requestId: 'hlm:job1:window:0:0',
    jobId: 'job1',
    userId: 'user1',
    stage: HighlightStage.OBSERVE,
    prompt: { system: 'watch', user: 'sheets' },
    images: [{ base64: '/9j/AAAA' }, { base64: '/9j/BBBB' }],
    schema: z.object({ ok: z.boolean() }),
    maxOutputTokens: 500,
    signal: new AbortController().signal,
    chain: HighlightPlatformChain.VISION,
    policy: POLICY,
  };
}

describe('invokePlatform', () => {
  let db: FakeHighlightMoneyDb;
  let providerAnswers: Response[];
  let dialled: Array<{ url: string; body: Record<string, unknown> }>;
  let manager: HighlightPlatformCallManager;

  beforeEach(() => {
    db = new FakeHighlightMoneyDb();
    providerAnswers = [];
    dialled = [];
    vi.stubGlobal('fetch', async (url: string, init: { body?: string }) => {
      if (url.includes('/connectors/config')) {
        const isOllama = url.endsWith('OLLAMA');
        return Response.json({
          apiKey: 'key',
          baseUrl: isOllama ? 'https://ollama.test' : 'https://gemini.test/v1beta',
        });
      }
      dialled.push({ url, body: JSON.parse(init.body ?? '{}') as Record<string, unknown> });
      return providerAnswers.shift() ?? new Response('{}', { status: 500 });
    });
    const calls = new HighlightModelCallRepository(db.asPrisma());
    manager = new HighlightPlatformCallManager(
      calls,
      new HighlightPlatformModelClient(),
      new HighlightPlatformBudgetService(new HighlightPlatformBudgetRepository(db.asPrisma()), {
        active: async () => ({ version: 1, config: POLICY }),
      } as never),
      { rateFor: async () => priced(), maxCallMicroUsd: highlightCallMaxMicroUsd },
      passthroughPlatformCharge(),
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const openAi = (content: string): Response =>
    Response.json({
      choices: [{ message: { content } }],
      usage: { prompt_tokens: 100, completion_tokens: 20 },
    });

  it('sends every image and records the platform cost, a pick-time call that is no charged step', async () => {
    providerAnswers = [openAi('{"ok": true}')];
    const result = await manager.invoke(platformRequest());
    expect(result).toMatchObject({
      kind: HighlightModelResultKind.OK,
      costMicroUsd: 120n,
      chargedMicroUsd: 0n,
    });
    expect(dialled[0]?.url).toBe('https://gemini.test/v1beta/openai/chat/completions');
    expect(JSON.stringify(dialled[0]?.body).match(/image_url":\{/gu)).toHaveLength(2);
    expect(db.providerCosts.rows[0]).toMatchObject({
      costMicroUsd: 120n,
      units: 2,
      succeeded: true,
    });
    expect(db.reservations.rows).toHaveLength(0);
  });

  it('dials a stored wrong style in the shape the connector takes', async () => {
    providerAnswers = [openAi('{"ok": true}')];
    const wrongStyle = {
      ...POLICY,
      platformModelChains: {
        vision: [{ connector: 'GEMINI', model: 'flash', style: 'OLLAMA' }],
        text: [],
      },
    } as unknown as HighlightPolicyConfig;
    await expect(
      manager.invoke({ ...platformRequest(), policy: wrongStyle }),
    ).resolves.toMatchObject({ kind: HighlightModelResultKind.OK, provider: 'GEMINI' });
    expect(dialled[0]?.url).toBe('https://gemini.test/v1beta/openai/chat/completions');
  });

  it('walks the chain: a refused first model costs 0 and the second answers', async () => {
    providerAnswers = [
      new Response('{}', { status: 400 }),
      Response.json({ message: { content: '{"ok":false}' }, prompt_eval_count: 1, eval_count: 1 }),
    ];
    await expect(manager.invoke(platformRequest())).resolves.toMatchObject({
      kind: HighlightModelResultKind.OK,
      provider: 'OLLAMA',
    });
    expect(dialled[1]?.url).toBe('https://ollama.test/api/chat');
    expect(db.providerCosts.rows.map((row) => row['costMicroUsd'])).toEqual([0n, 2n]);
  });

  it.each([401, 402, 403])(
    'asks the next model on %i and says so when every one refused',
    async (status) => {
      providerAnswers = [new Response('{}', { status }), new Response('{}', { status })];
      await expect(manager.invoke(platformRequest())).resolves.toMatchObject({
        kind: HighlightModelResultKind.TRANSIENT,
        isProviderRefused: true,
      });
      expect(dialled).toHaveLength(2);
      expect(db.providerCosts.rows.map((row) => row['costMicroUsd'])).toEqual([0n, 0n]);
    },
  );

  it('does not call the chain refused when one model only failed for now', async () => {
    providerAnswers = [new Response('{}', { status: 402 }), new Response('{}', { status: 500 })];
    await expect(manager.invoke(platformRequest())).resolves.not.toHaveProperty(
      'isProviderRefused',
    );
  });

  it('asks a connector that refused its account for no other model', async () => {
    providerAnswers = [new Response('{}', { status: 402 })];
    const sameConnector = {
      ...POLICY,
      platformModelChains: {
        vision: [
          { connector: 'GEMINI', model: 'flash', style: 'OPENAI_COMPAT' },
          { connector: 'GEMINI', model: 'flash-lite', style: 'OPENAI_COMPAT' },
        ],
        text: [],
      },
    } as unknown as HighlightPolicyConfig;
    await expect(
      manager.invoke({ ...platformRequest(), policy: sameConnector }),
    ).resolves.toMatchObject({ isProviderRefused: true });
    expect(dialled).toHaveLength(1);
  });

  it('records an unknown cost as null, never zero, and reports invalid replies', async () => {
    providerAnswers = [new Response('{}', { status: 500 }), openAi('not json')];
    const result = await manager.invoke(platformRequest());
    expect(result.kind).toBe(HighlightModelResultKind.TRANSIENT);
    expect(db.providerCosts.rows[0]?.['costMicroUsd']).toBeNull();
  });

  it('stops at the daily budget without dialling, counting unknown calls', async () => {
    for (let index = 0; index < 20; index += 1) {
      db.providerCosts.insert({ idempotencyKey: `k${String(index)}`, costMicroUsd: null });
    }
    await expect(manager.invoke(platformRequest())).resolves.toEqual({
      kind: HighlightModelResultKind.TRANSIENT,
      errorCode: 'HIGHLIGHT_CAPACITY',
    });
    expect(dialled).toHaveLength(0);
  });
});

describe('admitPicks', () => {
  const rates = new Map<string, HighlightModelRate | null>();
  let entitlements: () => Promise<unknown>;
  let exposed: Set<string> | null;
  let slowPrice: () => Promise<void>;
  let admission: HighlightModelAdmissionManager;

  const plan = (overrides: Record<string, unknown> = {}): unknown => ({
    isAdmin: false,
    modelAccessMode: PlanModelAccessMode.ALLOW_COST_CLASSES,
    allowedCostClasses: [ModelCostClass.STANDARD],
    allowedModels: [],
    ...overrides,
  });

  beforeEach(() => {
    rates.clear();
    slowPrice = async () => {};
    entitlements = async () => plan();
    exposed = new Set(['["A","one"]', '["A","two"]', '["IMAGE_GEMINI","pic"]']);
    admission = new HighlightModelAdmissionManager(
      { getEntitlements: () => entitlements() } as unknown as EntitlementsAdapter,
      {
        exposedKeys: async () => exposed,
        visionKeys: async () => new Set(['a:one']),
      } as unknown as HighlightModelCatalogClient,
      {
        rateFor: async (_provider: string, model: string) => {
          await slowPrice();
          return rates.has(model) ? (rates.get(model) ?? null) : priced();
        },
        maxCallMicroUsd: highlightCallMaxMicroUsd,
      },
    );
  });

  const refusals = async (picks: Array<[string, string]>): Promise<Array<string | null>> => {
    const views = await admission.admit(
      'user1',
      picks.map(([provider, model]) => ({ provider, model })),
    );
    return views.map((view) => view.refusal);
  };

  it('admits an offered, priced, plan-allowed pick and reports vision', async () => {
    const views = await admission.admit('user1', [{ provider: 'A', model: 'one' }]);
    expect(views).toEqual([
      expect.objectContaining({ provider: 'A', model: 'one', refusal: null }),
    ]);
    expect(Object.keys(views[0] ?? {}).sort()).toEqual([
      'model',
      'provider',
      'refusal',
      'supportsVision',
    ]);
  });

  it('refuses unoffered, generation, duplicate, unpriced and stand-in picks', async () => {
    rates.set('two', priced({ isFallbackRate: true }));
    await expect(
      refusals([
        ['A', 'one'],
        ['A', 'one'],
        ['A', 'ghost'],
        ['IMAGE_GEMINI', 'pic'],
        ['A', 'two'],
      ]),
    ).resolves.toEqual([
      null,
      'HIGHLIGHT_MODELS_INVALID',
      'HIGHLIGHT_MODEL_NOT_ALLOWED',
      'HIGHLIGHT_MODEL_NOT_ALLOWED',
      'HIGHLIGHT_MODEL_NOT_PRICED',
    ]);
  });

  it('refuses a class the plan does not include, and a row that forbids compare', async () => {
    entitlements = async () => plan({ allowedCostClasses: [ModelCostClass.CHEAP] });
    await expect(refusals([['A', 'one']])).resolves.toEqual(['HIGHLIGHT_MODEL_NOT_ALLOWED']);
    entitlements = async () =>
      plan({
        allowedModels: [
          {
            provider: 'A',
            model: 'one',
            isAllowed: true,
            allowAsPrimary: true,
            allowInCompare: false,
          },
        ],
      });
    await expect(refusals([['A', 'one']])).resolves.toEqual(['HIGHLIGHT_MODEL_NOT_ALLOWED']);
  });

  // Owner 2026-11-30: a Free job may use any provider its plan allows (chat calls it for us).
  it('offers a Free user every provider the plan allows, whatever the policy chains use', async () => {
    exposed = new Set(['["A","one"]', '["B","other"]']);
    const picks: Array<[string, string]> = [
      ['A', 'one'],
      ['B', 'other'],
    ];

    entitlements = async () => plan({ plan: { slug: 'free' } });
    await expect(refusals(picks)).resolves.toEqual([null, null]);
  });

  it('prices a whole catalog a few at a time and answers in the order asked', async () => {
    const picks: Array<[string, string]> = Array.from({ length: 40 }, (_unused, index) => [
      'A',
      `bulk-${String(index)}`,
    ]);
    exposed = new Set(picks.map(([provider, model]) => JSON.stringify([provider, model])));
    let running = 0;
    let most = 0;
    slowPrice = async () => {
      running += 1;
      most = Math.max(most, running);
      await new Promise((resolve) => setTimeout(resolve, 2));
      running -= 1;
    };

    const views = await admission.admit(
      'user1',
      picks.map(([provider, model]) => ({ provider, model })),
    );

    expect(views.map((view) => view.model)).toEqual(picks.map(([, model]) => model));
    expect(most).toBeGreaterThan(1);
    expect(most).toBeLessThanOrEqual(8);
  });

  it('refuses every pick for an ended trial', async () => {
    entitlements = async () => {
      throw new EntitlementsRequestError(403, 'PLAN_TRIAL_EXPIRED');
    };
    await expect(refusals([['A', 'one']])).resolves.toEqual(['HIGHLIGHT_MODEL_NOT_ALLOWED']);
  });

  it.each([
    ['entitlements are down', () => (entitlements = async () => Promise.reject(new Error('x')))],
    [
      'the service token is refused',
      () =>
        (entitlements = async () =>
          Promise.reject(new EntitlementsRequestError(401, 'UNAUTHORIZED'))),
    ],
    ['the catalog is down', () => (exposed = null)],
    ['a price cannot be read', () => rates.set('one', null)],
  ])('fails closed when %s', async (_label, breakIt) => {
    breakIt();
    await expect(refusals([['A', 'one']])).rejects.toThrow('HIGHLIGHT_MODEL_CHECK_UNAVAILABLE');
  });
});
