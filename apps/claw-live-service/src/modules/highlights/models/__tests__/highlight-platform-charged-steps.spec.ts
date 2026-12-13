// ADR-303: which platform calls go through the platform charge port, with what, and what the caller
// gets back. The charge port itself (the money) is proven in billing/__tests__/highlight-platform-charge.spec.ts.
import {
  HighlightErrorCode,
  HighlightPauseReason,
  type HighlightPolicyConfig,
  HighlightStage,
  ModelCostClass,
} from '@claw/shared-types';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import { FakeHighlightMoneyDb } from '../../billing/__tests__/helpers/fake-highlight-money-db.helper';
import { highlightCallMaxMicroUsd } from '../../billing/utilities/highlight-call-cost.utility';
import { HighlightChargeOutcomeKind } from '../../contracts/enums/highlight-charge-outcome-kind.enum';
import { HighlightModelResultKind } from '../../contracts/enums/highlight-model-result-kind.enum';
import { HighlightPlatformChargeCategory as Step } from '../../contracts/enums/highlight-platform-charge-category.enum';
import { HighlightPlatformChain } from '../../contracts/enums/highlight-platform-chain.enum';
import { HighlightError } from '../../contracts/errors/highlight.error';
import type { HighlightPlatformChargePort } from '../../contracts/ports/highlight-platform-charge.port';
import type { HighlightPlatformModelRequest } from '../../contracts/types/highlight-model.types';
import type {
  HighlightPlatformCall,
  HighlightPlatformWork,
} from '../../contracts/types/highlight-platform-charge.types';
import type { HighlightModelRate } from '../../contracts/types/highlight-pricing.types';
import { HighlightPlatformModelClient } from '../clients/highlight-platform-model.client';
import { HighlightPlatformCallManager } from '../managers/highlight-platform-call.manager';
import { HighlightModelCallRepository } from '../repositories/highlight-model-call.repository';
import { HighlightPlatformBudgetRepository } from '../repositories/highlight-platform-budget.repository';
import { HighlightPlatformBudgetService } from '../services/highlight-platform-budget.service';

vi.mock('../../../../app/config/app.config', () => ({
  AppConfig: {
    get: () => ({
      CONNECTOR_SERVICE_URL: 'http://connector.test',
      INTER_SERVICE_AUTH_TOKEN: 'token',
    }),
  },
}));

const RATE = {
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
} as unknown as HighlightModelRate;

const POLICY = {
  platformDailyBudgetMicroUsd: 1_000_000,
  platformModelChains: {
    vision: [{ connector: 'GEMINI', model: 'flash', style: 'OPENAI_COMPAT' }],
    text: [{ connector: 'GEMINI', model: 'flash', style: 'OPENAI_COMPAT' }],
  },
} as unknown as HighlightPolicyConfig;

function request(
  stage: HighlightStage,
  requestId: string,
  chain = HighlightPlatformChain.TEXT,
): HighlightPlatformModelRequest<{ ok: boolean }> {
  return {
    requestId,
    jobId: 'job1',
    userId: 'user1',
    stage,
    prompt: { system: 'system', user: 'user' },
    images: [],
    schema: z.object({ ok: z.boolean() }),
    maxOutputTokens: 500,
    signal: new AbortController().signal,
    chain,
    policy: POLICY,
  };
}

let dialled: number;
let answers: Response[];
let seen: HighlightPlatformCall[];
let works: Array<HighlightPlatformWork<unknown>>;
let next: () => Promise<{ kind: HighlightChargeOutcomeKind; reason?: HighlightPauseReason }>;
let manager: HighlightPlatformCallManager;

const port: HighlightPlatformChargePort = {
  run: async (call, work) => {
    seen.push(call);
    const outcome = await next();
    if (outcome.kind === HighlightChargeOutcomeKind.PAUSED) {
      return { kind: HighlightChargeOutcomeKind.PAUSED, reason: outcome.reason as never };
    }
    const done = await work();
    works.push(done);
    return {
      kind: HighlightChargeOutcomeKind.COMPLETED,
      value: done.value,
      chargedMicroUsd: 7n,
    } as never;
  },
};

beforeEach(() => {
  dialled = 0;
  seen = [];
  works = [];
  answers = [];
  next = async () => ({ kind: HighlightChargeOutcomeKind.COMPLETED });
  const db = new FakeHighlightMoneyDb();
  db.addJob({ planSlug: 'pro' });
  vi.stubGlobal('fetch', async (url: string) => {
    if (url.includes('/connectors/config')) {
      return Response.json({ apiKey: 'key', baseUrl: 'https://gemini.test/v1beta' });
    }
    dialled += 1;
    return answers.shift() ?? new Response('{}', { status: 500 });
  });
  manager = new HighlightPlatformCallManager(
    new HighlightModelCallRepository(db.asPrisma()),
    new HighlightPlatformModelClient(),
    new HighlightPlatformBudgetService(new HighlightPlatformBudgetRepository(db.asPrisma()), {
      active: async () => ({ version: 1, config: POLICY }),
    } as never),
    { rateFor: async () => RATE, maxCallMicroUsd: highlightCallMaxMicroUsd },
    port,
  );
});

afterEach(() => vi.unstubAllGlobals());

const openAi = (content: string): Response =>
  Response.json({
    choices: [{ message: { content } }],
    usage: { prompt_tokens: 100, completion_tokens: 20 },
  });

describe('which platform calls are charged to the user', () => {
  it.each([
    ['an OBSERVE request', HighlightStage.OBSERVE, 'hlp:job1:unit0#2', Step.SWEEP],
    ['a clip research call', HighlightStage.COPY, 'hlp:job1:research:3', Step.CLIP_RESEARCH],
    ['a caption correction call', HighlightStage.RENDER, 'hlk:clip1:1:0', Step.CAPTION_CORRECTION],
  ])('%s, with its own request id and the winning call’s cost', async (_name, stage, id, step) => {
    answers = [openAi('{"ok": true}')];
    const result = await manager.invoke(request(stage, id));
    expect(seen).toEqual([
      expect.objectContaining({ category: step, jobId: 'job1', userId: 'user1', requestId: id }),
    ]);
    // 100 input and 20 output tokens at 1 micro-USD a thousand: what the provider reported.
    expect(works).toEqual([expect.objectContaining({ isUsable: true, costMicroUsd: 120n })]);
    expect(result).toMatchObject({ kind: HighlightModelResultKind.OK, value: { ok: true } });
  });

  it.each([
    ['RESEARCH identify', HighlightStage.RESEARCH, 'hlp:job1:identify'],
    ['a caption translation', HighlightStage.RENDER, 'hlc:clip1:1:0'],
    ['a COPY unit that is not a clip research', HighlightStage.COPY, 'hlp:job1:clip:3'],
    ['a correction id of another shape', HighlightStage.RENDER, 'hlk:clip1:x'],
  ])('%s stays the platform’s cost: no charge port, as before', async (_name, stage, id) => {
    answers = [openAi('{"ok": true}')];
    const result = await manager.invoke(request(stage, id));
    expect(seen).toHaveLength(0);
    expect(result).toMatchObject({ kind: HighlightModelResultKind.OK, chargedMicroUsd: 0n });
  });
});

describe('what a refusal or a failure gives back', () => {
  it('a charge port that refuses is a pause, and nothing is dialled', async () => {
    next = async () => ({
      kind: HighlightChargeOutcomeKind.PAUSED,
      reason: HighlightPauseReason.APPROVED_CAP,
    });
    const result = await manager.invoke(request(HighlightStage.COPY, 'hlp:job1:research:1'));
    expect(result).toEqual({
      kind: HighlightModelResultKind.PAUSED,
      reason: HighlightPauseReason.APPROVED_CAP,
    });
    expect(dialled).toBe(0);
  });

  it('a reply that cannot be read is reported as not usable, with no cost to charge', async () => {
    answers = [openAi('not json'), openAi('still not')];
    const result = await manager.invoke(request(HighlightStage.COPY, 'hlp:job1:research:1'));
    expect(result.kind).toBe(HighlightModelResultKind.INVALID_REPLY);
    expect(works).toEqual([expect.objectContaining({ isUsable: false, costMicroUsd: null })]);
  });

  it('a provider that failed is reported as not usable', async () => {
    answers = [new Response('{}', { status: 500 })];
    const result = await manager.invoke(request(HighlightStage.RENDER, 'hlk:clip1:1:0'));
    expect(result.kind).toBe(HighlightModelResultKind.TRANSIENT);
    expect(works).toEqual([expect.objectContaining({ isUsable: false, costMicroUsd: null })]);
  });

  it('a meter that cannot answer is a transient failure the unit retries, never a pause', async () => {
    next = async () => {
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_BILLING_UNAVAILABLE);
    };
    await expect(
      manager.invoke(request(HighlightStage.COPY, 'hlp:job1:research:1')),
    ).resolves.toMatchObject({
      kind: HighlightModelResultKind.TRANSIENT,
      errorCode: HighlightErrorCode.HIGHLIGHT_BILLING_UNAVAILABLE,
    });
    expect(dialled).toBe(0);
  });

  it('any other error is not swallowed', async () => {
    next = async () => {
      throw new Error('database down');
    };
    await expect(
      manager.invoke(request(HighlightStage.COPY, 'hlp:job1:research:1')),
    ).rejects.toThrow('database down');
  });

  it('a stopped unit sends nothing and asks the port for nothing', async () => {
    const controller = new AbortController();
    controller.abort();
    const result = await manager.invoke({
      ...request(HighlightStage.COPY, 'hlp:job1:research:1'),
      signal: controller.signal,
    });
    expect(result.kind).toBe(HighlightModelResultKind.TRANSIENT);
    expect(seen).toHaveLength(0);
    expect(dialled).toBe(0);
  });
});
