// ADR-255: a picked model that cannot answer is replaced for the rest of the job. The manager and
// the candidate rules are real; only what they stand on is faked (the call of one model, the
// recorded replies, the replacement table, the catalog, admission, prices and the policy).
import { HighlightErrorCode, HighlightStage, ModelCostClass } from '@claw/shared-types';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import { HighlightModelResultKind } from '../../contracts/enums/highlight-model-result-kind.enum';
import { HighlightError } from '../../contracts/errors/highlight.error';
import type {
  HighlightModelResult,
  HighlightPickedModelRequest,
} from '../../contracts/types/highlight-model.types';
import type { HighlightModelRate } from '../../contracts/types/highlight-pricing.types';
import { HighlightPickCandidateManager } from '../managers/highlight-pick-candidate.manager';
import { HighlightPickFallbackManager } from '../managers/highlight-pick-fallback.manager';
import type {
  HighlightFallbackCatalog,
  HighlightFallbackModel,
  HighlightNewPickReplacement,
  HighlightPickReplacementRecord,
} from '../types/highlight-fallback.types';

const REQUEST_ID = 'hlm:job-1:model:1:batch:0:1';
const SECOND_REQUEST_ID = 'hlm:job-1:model:1:batch:1:1';

function rate(input: number, output: number): HighlightModelRate {
  return {
    rates: {
      inputPerMillionMicroUsd: input,
      outputPerMillionMicroUsd: output,
      cachedInputPerMillionMicroUsd: null,
      cacheWritePerMillionMicroUsd: null,
      reasoningPerMillionMicroUsd: null,
      costClass: ModelCostClass.CHEAP,
    },
    isPriced: true,
    isFallbackRate: false,
  } as unknown as HighlightModelRate;
}

function entry(
  provider: string,
  model: string,
  price: number,
  supportsVision = false,
): HighlightFallbackModel {
  return {
    provider,
    model,
    supportsVision,
    inputMicroUsd: price,
    outputMicroUsd: price,
  };
}

const ok = (provider: string, model: string): HighlightModelResult<unknown> => ({
  kind: HighlightModelResultKind.OK,
  value: { fine: true },
  provider,
  model,
  inputTokens: 1,
  outputTokens: 1,
  costMicroUsd: 0n,
  chargedMicroUsd: 0n,
  replayed: false,
});
const providerDown = (code = 'CLOUD_PROVIDER_UNAVAILABLE'): HighlightModelResult<unknown> => ({
  kind: HighlightModelResultKind.TRANSIENT,
  errorCode: HighlightErrorCode.HIGHLIGHT_MODEL_UNAVAILABLE,
  pickFault: code,
});
const unusable = (): HighlightModelResult<unknown> => ({
  kind: HighlightModelResultKind.INVALID_REPLY,
  errorCode: HighlightErrorCode.HIGHLIGHT_MODEL_REPLY_INVALID,
  pickFault: 'HIGHLIGHT_MODEL_REPLY_INVALID',
});

type Harness = ReturnType<typeof build>;
type Options = {
  plan?: string;
  picks?: Array<{ position: number; provider: string; model: string; supportsVision: boolean }>;
  catalog?: HighlightFallbackCatalog | null;
  chain?: Array<{ connector: string; model: string }>;
  refused?: ReadonlySet<string>;
  visionModels?: ReadonlySet<string>;
  rates?: Map<string, HighlightModelRate | null>;
};

function build(options: Options = {}) {
  const stored: HighlightPickReplacementRecord[] = [];
  const records = new Set<string>();
  const asked: Array<{ requestId: string; provider: string; model: string }> = [];
  const scripts = new Map<string, HighlightModelResult<unknown>[]>();
  const picks = options.picks ?? [
    { position: 0, provider: 'A', model: 'lead', supportsVision: false },
    { position: 1, provider: 'P', model: 'pick', supportsVision: false },
    { position: 2, provider: 'B', model: 'other', supportsVision: false },
  ];
  let racing: ((input: HighlightNewPickReplacement) => void) | null = null;
  const picked = {
    invoke: vi.fn(async (call: HighlightPickedModelRequest<unknown>) => {
      asked.push({ requestId: call.requestId, provider: call.provider, model: call.model });
      const queue = scripts.get(`${call.provider}/${call.model}`) ?? [];
      const next = queue.length > 1 ? queue.shift() : queue[0];
      return next ?? ok(call.provider, call.model);
    }),
  };
  const calls = {
    findByRequestId: vi.fn(async (id: string) => (records.has(id) ? { requestId: id } : null)),
  };
  const replacements = {
    jobFacts: vi.fn(async () => ({
      jobId: 'job-1',
      userId: 'user-1',
      planSlug: options.plan ?? 'pro',
      policyVersion: 1,
      picks,
    })),
    listForJob: vi.fn(async () => stored.map((row) => ({ ...row }))),
    create: vi.fn(async (input: HighlightNewPickReplacement) => {
      racing?.(input);
      racing = null;
      const clash = stored.some(
        (row) =>
          (row.position === input.position && row.sequence === input.sequence) ||
          (row.provider === input.provider && row.model === input.model),
      );
      if (clash) return false;
      const { jobId: _jobId, ...row } = input;
      stored.push(row);
      return true;
    }),
  };
  const admission = {
    admit: vi.fn(async (_user: string, wanted: Array<{ provider: string; model: string }>) =>
      wanted.map((pick) => ({
        ...pick,
        supportsVision:
          options.visionModels?.has(`${pick.provider}/${pick.model}`) ??
          options.catalog?.models.find(
            (entry2) => entry2.provider === pick.provider && entry2.model === pick.model,
          )?.supportsVision ??
          false,
        refusal: options.refused?.has(`${pick.provider}/${pick.model}`)
          ? HighlightErrorCode.HIGHLIGHT_MODEL_NOT_ALLOWED
          : null,
      })),
    ),
  };
  const catalog = {
    fallbackCatalog: vi.fn(async () => options.catalog ?? { models: [], downProviders: new Set() }),
  };
  const rates = options.rates ?? new Map<string, HighlightModelRate | null>();
  const pricing = {
    rateFor: vi.fn(async (provider: string, model: string) => {
      const key = `${provider}/${model}`;
      return rates.has(key) ? (rates.get(key) ?? null) : rate(100, 100);
    }),
    maxCallMicroUsd: (value: HighlightModelRate) =>
      BigInt(
        (value.rates.inputPerMillionMicroUsd ?? 0) + (value.rates.outputPerMillionMicroUsd ?? 0),
      ),
  };
  const policy = {
    byVersion: async () => ({
      version: 1,
      config: { platformModelChains: { vision: [], text: options.chain ?? [] } },
    }),
  };
  const candidates = new HighlightPickCandidateManager(
    admission as never,
    catalog as never,
    pricing as never,
    policy as never,
  );
  const manager = new HighlightPickFallbackManager(
    picked as never,
    calls as never,
    replacements as never,
    candidates,
  );
  return {
    manager,
    picked,
    calls,
    replacements,
    admission,
    catalog,
    stored,
    records,
    asked,
    scripts,
    script: (key: string, ...results: HighlightModelResult<unknown>[]) => scripts.set(key, results),
    race: (hook: (input: HighlightNewPickReplacement) => void) => {
      racing = hook;
    },
  };
}

function request(
  requestId = REQUEST_ID,
  extra: Partial<HighlightPickedModelRequest<unknown>> = {},
): HighlightPickedModelRequest<unknown> {
  return {
    requestId,
    jobId: 'job-1',
    userId: 'user-1',
    stage: HighlightStage.JUDGE,
    position: 1,
    provider: 'P',
    model: 'pick',
    prompt: { system: 'system', user: 'user' },
    images: [],
    schema: z.unknown(),
    maxOutputTokens: 100,
    signal: new AbortController().signal,
    ...extra,
  };
}

let world: Harness;

beforeEach(() => {
  world = build({
    catalog: {
      models: [entry('Q', 'cheap', 50), entry('Q', 'equal', 100), entry('Q', 'dear', 900)],
      downProviders: new Set(),
    },
  });
});

describe('a pick the provider could not answer is replaced for the rest of the job', () => {
  it('429 on the pick, then the replacement answers; it is recorded and kept for later units', async () => {
    world.script('P/pick', providerDown());

    const result = await world.manager.invoke(request());

    expect(result).toMatchObject({
      kind: HighlightModelResultKind.OK,
      provider: 'Q',
      model: 'equal',
    });
    expect(world.asked).toEqual([
      { requestId: REQUEST_ID, provider: 'P', model: 'pick' },
      { requestId: `${REQUEST_ID}:f1`, provider: 'Q', model: 'equal' },
    ]);
    expect(world.stored).toEqual([
      {
        position: 1,
        sequence: 1,
        provider: 'Q',
        model: 'equal',
        supportsVision: false,
        replacedProvider: 'P',
        replacedModel: 'pick',
        reasonCode: 'CLOUD_PROVIDER_UNAVAILABLE',
        source: 'CATALOG',
      },
    ]);

    // The next unit of the same pick never asks the failed model again.
    world.asked.length = 0;
    await world.manager.invoke(request(SECOND_REQUEST_ID));
    expect(world.asked).toEqual([
      { requestId: `${SECOND_REQUEST_ID}:f1`, provider: 'Q', model: 'equal' },
    ]);
  });

  it('an unusable reply (after the repair) is replaced too', async () => {
    world.script('P/pick', unusable());

    const result = await world.manager.invoke(request());

    expect(result).toMatchObject({ kind: HighlightModelResultKind.OK, model: 'equal' });
    expect(world.stored[0]).toMatchObject({ reasonCode: 'HIGHLIGHT_MODEL_REPLY_INVALID' });
  });

  it('never says why a pick failed to the caller', async () => {
    world = build({ catalog: { models: [], downProviders: new Set() } });
    world.script('P/pick', providerDown());

    const result = await world.manager.invoke(request());

    expect(result).toEqual({
      kind: HighlightModelResultKind.REFUSED,
      errorCode: HighlightErrorCode.HIGHLIGHT_MODEL_UNAVAILABLE,
    });
  });
});

describe('who pays and what a replacement may cost', () => {
  it('a billed job refuses a replacement dearer than the pick and takes a cheaper or equal one', async () => {
    world = build({
      catalog: {
        models: [entry('Q', 'dear', 900), entry('Q', 'cheap', 50)],
        downProviders: new Set(),
      },
      rates: new Map([
        ['P/pick', rate(100, 100)],
        ['Q/dear', rate(900, 900)],
        ['Q/cheap', rate(50, 50)],
      ]),
    });
    world.script('P/pick', providerDown());

    const result = await world.manager.invoke(request());

    expect(result).toMatchObject({ kind: HighlightModelResultKind.OK, model: 'cheap' });
    expect(world.asked.map((call) => call.model)).toEqual(['pick', 'cheap']);
  });

  it('a billed job with nothing at or below the pick price fails the unit at once', async () => {
    world = build({
      catalog: { models: [entry('Q', 'dear', 900)], downProviders: new Set() },
      rates: new Map([
        ['P/pick', rate(100, 100)],
        ['Q/dear', rate(900, 900)],
      ]),
    });
    world.script('P/pick', providerDown());

    const result = await world.manager.invoke(request());

    expect(result).toEqual({
      kind: HighlightModelResultKind.REFUSED,
      errorCode: HighlightErrorCode.HIGHLIGHT_MODEL_UNAVAILABLE,
    });
    expect(world.stored).toEqual([]);
    expect(world.asked).toHaveLength(1);
  });

  it('a billed job never takes a stand-in price or an unpriced model', async () => {
    world = build({
      catalog: { models: [entry('Q', 'standin', 10)], downProviders: new Set() },
      rates: new Map([
        ['P/pick', rate(100, 100)],
        ['Q/standin', { ...rate(10, 10), isFallbackRate: true } as HighlightModelRate],
      ]),
    });
    world.script('P/pick', providerDown());

    await expect(world.manager.invoke(request())).resolves.toMatchObject({
      kind: HighlightModelResultKind.REFUSED,
    });
  });

  it('a Free job is paid by the platform: the cheapest model first, not bounded by the pick', async () => {
    world = build({
      plan: 'free',
      catalog: {
        models: [entry('Q', 'dear', 900), entry('Q', 'free', 0), entry('Q', 'cheap', 50)],
        downProviders: new Set(),
      },
      rates: new Map([['P/pick', rate(0, 0)]]),
    });
    world.script('P/pick', providerDown());

    const result = await world.manager.invoke(request());

    expect(result).toMatchObject({ model: 'free' });
    // The next failure goes on to the next cheapest, even though it costs more than the pick.
    world.script('Q/free', providerDown());
    await world.manager.invoke(request(SECOND_REQUEST_ID));
    expect(world.stored.map((row) => row.model)).toEqual(['free', 'cheap']);
  });

  it('the platform text chain comes before the rest of the catalog', async () => {
    world = build({
      chain: [{ connector: 'C', model: 'chain-model' }],
      catalog: { models: [entry('Q', 'cheap', 1)], downProviders: new Set() },
    });
    world.script('P/pick', providerDown());

    await world.manager.invoke(request());

    expect(world.stored[0]).toMatchObject({
      provider: 'C',
      model: 'chain-model',
      source: 'PLATFORM_CHAIN',
    });
  });
});

describe('what never swaps the model', () => {
  it.each([
    [
      'a plan refusal',
      {
        kind: HighlightModelResultKind.REFUSED,
        errorCode: HighlightErrorCode.HIGHLIGHT_MODEL_NOT_ALLOWED,
      },
    ],
    [
      'the daily budget',
      {
        kind: HighlightModelResultKind.TRANSIENT,
        errorCode: HighlightErrorCode.HIGHLIGHT_CAPACITY,
      },
    ],
    [
      'chat or auth being down',
      {
        kind: HighlightModelResultKind.TRANSIENT,
        errorCode: HighlightErrorCode.HIGHLIGHT_MODEL_UNAVAILABLE,
      },
    ],
    [
      'a billing meter that cannot answer',
      {
        kind: HighlightModelResultKind.TRANSIENT,
        errorCode: HighlightErrorCode.HIGHLIGHT_BILLING_UNAVAILABLE,
      },
    ],
    ['the wallet or a quota', { kind: HighlightModelResultKind.PAUSED, reason: 'CREDITS' }],
  ])('%s is returned as it is, with no candidate looked for', async (_label, failure) => {
    world.script('P/pick', failure as HighlightModelResult<unknown>);

    await expect(world.manager.invoke(request())).resolves.toEqual(failure);

    expect(world.catalog.fallbackCatalog).not.toHaveBeenCalled();
    expect(world.stored).toEqual([]);
    expect(world.asked).toHaveLength(1);
  });

  it('an unreadable catalog, plan or price is an outage to wait out, not "no model"', async () => {
    world.script('P/pick', providerDown());
    world.catalog.fallbackCatalog.mockResolvedValueOnce(null as never);

    await expect(world.manager.invoke(request())).resolves.toEqual({
      kind: HighlightModelResultKind.TRANSIENT,
      errorCode: HighlightErrorCode.HIGHLIGHT_MODEL_UNAVAILABLE,
    });

    world.admission.admit.mockRejectedValueOnce(
      new HighlightError(HighlightErrorCode.HIGHLIGHT_MODEL_UNAVAILABLE),
    );
    await expect(world.manager.invoke(request(SECOND_REQUEST_ID))).resolves.toMatchObject({
      kind: HighlightModelResultKind.TRANSIENT,
    });
    expect(world.stored).toEqual([]);
  });

  it('a job that was aborted is not given another model', async () => {
    const controller = new AbortController();
    world.script('P/pick', providerDown());
    world.picked.invoke.mockImplementationOnce(async () => {
      controller.abort();
      return providerDown();
    });

    const result = await world.manager.invoke(request(REQUEST_ID, { signal: controller.signal }));

    expect(result).toEqual({
      kind: HighlightModelResultKind.TRANSIENT,
      errorCode: HighlightErrorCode.HIGHLIGHT_MODEL_UNAVAILABLE,
    });
    expect(world.stored).toEqual([]);
  });
});

describe('which models may replace a pick', () => {
  it('never a model another pick of the job uses, nor one that is down, nor a media model', async () => {
    world = build({
      catalog: {
        models: [
          entry('B', 'other', 1),
          entry('A', 'lead', 1),
          entry('DOWN', 'x', 1),
          entry('IMAGE_GEN', 'draw', 1),
          entry('Q', 'ok', 100),
        ],
        downProviders: new Set(['DOWN']),
      },
    });
    world.script('P/pick', providerDown());

    await world.manager.invoke(request());

    expect(world.stored.map((row) => row.model)).toEqual(['ok']);
  });

  it('a replacement of a pick that reads images reads images too', async () => {
    world = build({
      picks: [
        { position: 0, provider: 'A', model: 'lead', supportsVision: true },
        { position: 1, provider: 'P', model: 'pick', supportsVision: true },
      ],
      catalog: {
        models: [entry('Q', 'blind', 100), entry('Q', 'eyes', 100, true)],
        downProviders: new Set(),
      },
    });
    world.script('P/pick', providerDown());

    const result = await world.manager.invoke(request());

    expect(result).toMatchObject({ model: 'eyes' });
    expect(world.stored[0]).toMatchObject({ supportsVision: true });
  });

  it('a model the user may not use is skipped', async () => {
    world = build({
      catalog: {
        models: [entry('Q', 'locked', 10), entry('Q', 'ok', 20)],
        downProviders: new Set(),
      },
      refused: new Set(['Q/locked']),
    });
    world.script('P/pick', providerDown());

    await world.manager.invoke(request());

    expect(world.stored.map((row) => row.model)).toEqual(['ok']);
  });

  it('after a rate limit the other providers come first; an empty account removes its provider', async () => {
    world = build({
      catalog: {
        models: [entry('P', 'sibling', 100), entry('Q', 'far', 100)],
        downProviders: new Set(),
      },
    });
    world.script('P/pick', providerDown());
    await world.manager.invoke(request());
    expect(world.stored.map((row) => row.model)).toEqual(['far']);

    world = build({
      catalog: {
        models: [entry('P', 'sibling', 100), entry('P', 'sibling2', 100)],
        downProviders: new Set(),
      },
    });
    world.script('P/pick', providerDown('PROVIDER_CREDIT_EXHAUSTED'));
    await expect(world.manager.invoke(request())).resolves.toMatchObject({
      kind: HighlightModelResultKind.REFUSED,
    });
    expect(world.stored).toEqual([]);
  });

  it('another pick that took the model first sends the choice on to the next model', async () => {
    world.script('P/pick', providerDown());
    world.race((input) => {
      // Pick 2 replaced itself with the model this pick chose, a moment earlier.
      world.stored.push({
        position: 2,
        sequence: 1,
        provider: input.provider,
        model: input.model,
        supportsVision: false,
        replacedProvider: 'B',
        replacedModel: 'other',
        reasonCode: 'CLOUD_PROVIDER_UNAVAILABLE',
        source: 'CATALOG',
      });
    });

    const result = await world.manager.invoke(request());

    expect(result).toMatchObject({ kind: HighlightModelResultKind.OK, model: 'cheap' });
    expect(new Set(world.stored.map((row) => `${row.provider}/${row.model}`)).size).toBe(
      world.stored.length,
    );
  });

  it('a replacement another holder wrote first for the same sequence is the one that stands', async () => {
    world.script('P/pick', providerDown());
    world.race(() => {
      world.stored.push({
        position: 1,
        sequence: 1,
        provider: 'Q',
        model: 'cheap',
        supportsVision: false,
        replacedProvider: 'P',
        replacedModel: 'pick',
        reasonCode: 'CLOUD_PROVIDER_UNAVAILABLE',
        source: 'CATALOG',
      });
    });

    const result = await world.manager.invoke(request());

    expect(result).toMatchObject({ model: 'cheap' });
    expect(world.stored).toHaveLength(1);
  });
});

describe('two replacements at most, and a repeated request id never dials again', () => {
  it('when every candidate fails the unit ends at once with the pick failure code', async () => {
    world.script('P/pick', providerDown());
    world.script('Q/equal', providerDown());
    world.script('Q/cheap', providerDown());

    const result = await world.manager.invoke(request());

    expect(result).toEqual({
      kind: HighlightModelResultKind.REFUSED,
      errorCode: HighlightErrorCode.HIGHLIGHT_MODEL_UNAVAILABLE,
    });
    expect(world.stored.map((row) => row.sequence)).toEqual([1, 2]);
    expect(world.asked).toHaveLength(3);

    // The next unit asks only the last model once more and never makes a third replacement.
    world.asked.length = 0;
    await world.manager.invoke(request(SECOND_REQUEST_ID));
    expect(world.asked).toEqual([
      { requestId: `${SECOND_REQUEST_ID}:f2`, provider: 'Q', model: 'cheap' },
    ]);
    expect(world.stored).toHaveLength(2);
  });

  it('an unusable last reply stays an unusable reply', async () => {
    world.script('P/pick', unusable());
    world.script('Q/equal', unusable());
    world.script('Q/cheap', unusable());

    await expect(world.manager.invoke(request())).resolves.toEqual({
      kind: HighlightModelResultKind.INVALID_REPLY,
      errorCode: HighlightErrorCode.HIGHLIGHT_MODEL_REPLY_INVALID,
    });
  });

  it('replays a recorded reply of the replacement without dialling anything else', async () => {
    world.stored.push({
      position: 1,
      sequence: 1,
      provider: 'Q',
      model: 'equal',
      supportsVision: false,
      replacedProvider: 'P',
      replacedModel: 'pick',
      reasonCode: 'CLOUD_PROVIDER_UNAVAILABLE',
      source: 'CATALOG',
    });
    world.records.add(`${REQUEST_ID}:f1`);

    const result = await world.manager.invoke(request());

    expect(result).toMatchObject({ kind: HighlightModelResultKind.OK, model: 'equal' });
    expect(world.asked).toEqual([{ requestId: `${REQUEST_ID}:f1`, provider: 'Q', model: 'equal' }]);
    expect(world.catalog.fallbackCatalog).not.toHaveBeenCalled();
  });

  it('replays the pick’s own recorded reply even after the pick was replaced for later units', async () => {
    world.stored.push({
      position: 1,
      sequence: 1,
      provider: 'Q',
      model: 'equal',
      supportsVision: false,
      replacedProvider: 'P',
      replacedModel: 'pick',
      reasonCode: 'CLOUD_PROVIDER_UNAVAILABLE',
      source: 'CATALOG',
    });
    world.records.add(REQUEST_ID);

    await world.manager.invoke(request());

    expect(world.asked).toEqual([{ requestId: REQUEST_ID, provider: 'P', model: 'pick' }]);
  });

  it('refuses a request id longer than the replacement and repair suffixes allow', async () => {
    await expect(world.manager.invoke(request('x'.repeat(119)))).rejects.toThrow(RangeError);
    await expect(world.manager.invoke(request('x'.repeat(118)))).resolves.toMatchObject({
      kind: HighlightModelResultKind.OK,
    });
  });
});
