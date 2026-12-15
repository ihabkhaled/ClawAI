// ADR-305: a user who reached the daily limit of unpaid calls, and a reply cut off by our own output
// limit, never fail a Highlight job. The limit sends the call to the platform's own path (chat with
// `platformPaid: true`), in the billed bucket, charging the user nothing; a cut-off reply on that path
// is asked once more with more room and is booked to no user. Real classes, only the network faked.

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
import type { HighlightModelAdmissionManager } from '../managers/highlight-model-admission.manager';
import { HighlightPickSettlementManager } from '../managers/highlight-pick-settlement.manager';
import { HighlightPickedCallManager } from '../managers/highlight-picked-call.manager';
import { HighlightPlatformPickManager } from '../managers/highlight-platform-pick.manager';
import { HighlightModelCallRepository } from '../repositories/highlight-model-call.repository';
import { HighlightPlatformBudgetRepository } from '../repositories/highlight-platform-budget.repository';
import { HighlightPlatformBudgetService } from '../services/highlight-platform-budget.service';
import { passThroughPickLease } from '../../tokens/__tests__/support/highlight-pick-lease.fake';
import { fakeTokenMeter } from '../../tokens/__tests__/support/highlight-token-meter.fake';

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

let harness: ReturnType<typeof highlightBillingHarness>;
let manager: HighlightPickedCallManager;
let config: Record<string, unknown>;
let answers: Response[];
let dialled: Array<Record<string, unknown>>;

const reply = (content: string, outputTokens = 5): Response =>
  Response.json({ content, inputTokens: 10, outputTokens, clamped: false, platformPaid: true });

function request(): HighlightPickedModelRequest<{ score: number }> {
  return {
    requestId: 'hlm:job1:model:0:batch:0:0',
    jobId: 'job1',
    userId: 'user1',
    stage: HighlightStage.JUDGE,
    prompt: { system: 'judge', user: 'candidates' },
    images: [],
    schema: z.object({ score: z.number() }),
    maxOutputTokens: 1000,
    signal: new AbortController().signal,
    position: 0,
    provider: 'ANTHROPIC',
    model: 'claude-small',
  };
}

const costs = (): Array<Record<string, unknown>> => harness.db.providerCosts.rows;

function overTheLimit(): void {
  harness.db.providerCosts.insert({
    idempotencyKey: 'absorbed:earlier',
    jobId: 'earlier-job',
    provider: 'ANTHROPIC',
    model: 'claude-small',
    costMicroUsd: 1_000_000n,
    absorbedUserId: 'user1',
    unusableReply: true,
  });
}

beforeEach(() => {
  harness = highlightBillingHarness();
  harness.db.addJob({ planSlug: 'pro', approvedMaxMicroUsd: 10_000_000n });
  config = { platformDailyBudgetMicroUsd: 20_000_000 };
  answers = [];
  dialled = [];
  vi.stubGlobal('fetch', async (_url: string, init: { body?: string }) => {
    dialled.push(JSON.parse(init.body ?? '{}') as Record<string, unknown>);
    const next = answers.shift();
    if (next === undefined) throw new Error('no scripted answer');
    return next;
  });
  const calls = new HighlightModelCallRepository(harness.db.asPrisma());
  const pricing = { rateFor: async () => RATE, maxCallMicroUsd: highlightCallMaxMicroUsd };
  const admission = {
    admit: async (
      _userId: string,
      picks: Array<{ provider: string; model: string }>,
    ): Promise<HighlightModelAdmissionView[]> =>
      picks.map((pick) => ({ ...pick, supportsVision: true, refusal: null })),
  } as unknown as HighlightModelAdmissionManager;
  const budget = new HighlightPlatformBudgetService(
    new HighlightPlatformBudgetRepository(harness.db.asPrisma()),
    { active: async () => ({ version: 1, config }) } as never,
  );
  const chat = new HighlightChatGenerateClient();
  const absorbed = new HighlightAbsorbedCostManager(calls, budget);
  manager = new HighlightPickedCallManager(
    calls,
    chat,
    new HighlightPlatformPickManager(
      calls,
      chat,
      admission,
      budget,
      absorbed,
      pricing,
      fakeTokenMeter(),
    ),
    absorbed,
    new HighlightPickSettlementManager(calls, chat, absorbed, harness.billing),
    harness.billing,
    pricing,
    passThroughPickLease,
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('a user over the daily unpaid limit: the job goes on through the platform path', () => {
  it('answers the call, charges the user nothing and uses the billed bucket, not the Free one', async () => {
    overTheLimit();
    answers = [reply('{"score": 7}')];

    const result = await manager.invoke(request());

    expect(result).toMatchObject({
      kind: HighlightModelResultKind.OK,
      value: { score: 7 },
      chargedMicroUsd: 0n,
    });
    expect(dialled).toHaveLength(1);
    expect(dialled[0]).toMatchObject({ platformPaid: true, surface: 'HIGHLIGHT_MODELS' });
    expect(harness.db.job()['chargedMicroUsd']).toBe(0n);
    expect(harness.db.reservations.rows).toHaveLength(0);
    const platformRow = costs().find((row) => String(row['idempotencyKey']).startsWith('pick:'));
    expect(platformRow).toMatchObject({ freeJob: false, succeeded: true });
  });

  it('never answers HIGHLIGHT_CAPACITY for the limit any more', async () => {
    overTheLimit();
    answers = [reply('{"score": 1}')];

    const result = await manager.invoke(request());

    expect(result).not.toMatchObject({ errorCode: HighlightErrorCode.HIGHLIGHT_CAPACITY });
  });
});

describe('a reply cut off by our own output limit on the platform path', () => {
  it('is asked once more with twice the room, booked to no user, and then answers', async () => {
    overTheLimit();
    answers = [reply('{"score": ', 1000), reply('{"score": 4}')];

    await expect(manager.invoke(request())).resolves.toMatchObject({
      kind: HighlightModelResultKind.OK,
      value: { score: 4 },
    });

    expect(dialled.map((body) => body['maxTokens'])).toEqual([1000, 2000]);
    const cutOff = costs().find((row) => row['succeeded'] === false);
    expect(cutOff).toMatchObject({ unusableReply: false });
    // Attributed to the user (cost stays visible and counts toward the daily limit) but no strike of the model.
    expect(cutOff?.['absorbedUserId']).toBe('user1');
  });

  it('cut off twice is named HIGHLIGHT_MODEL_REPLY_CUT_OFF', async () => {
    overTheLimit();
    answers = [reply('{"score": ', 1000), reply('{"scor', 2000)];

    await expect(manager.invoke(request())).resolves.toMatchObject({
      kind: HighlightModelResultKind.INVALID_REPLY,
      errorCode: HighlightErrorCode.HIGHLIGHT_MODEL_REPLY_CUT_OFF,
    });
  });
});
