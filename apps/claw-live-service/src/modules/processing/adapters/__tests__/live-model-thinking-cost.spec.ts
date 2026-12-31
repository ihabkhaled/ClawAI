// Live's platform-paid text and vision calls (ADR-221 amendment, 2026-12-01): every billed reply is
// priced on the tokens the provider bills, Gemini's hidden thinking included, exactly once, and the
// cost row that holds it is what the daily budget sums. A thinking model is given room to answer.

import { ModelCostClass } from '@claw/shared-types';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  GEMINI_LITE_REPLY,
  GEMINI_ONLY_THINKING_REPLY,
  GEMINI_PRO_CUT_OFF_REPLY,
  GEMINI_VISION_CUT_OFF_REPLY,
} from '../../../highlights/models/__tests__/support/gemini-thinking-replies.fixture';
import type { HighlightModelRateClient } from '../../../highlights/billing/clients/highlight-model-rate.client';
import type { HighlightModelRate } from '../../../highlights/contracts/types/highlight-pricing.types';
import { LiveModelError } from '../../errors/processing.errors';
import { LiveCouncilService } from '../../services/live-council.service';
import { LiveModelClient } from '../live-model.adapter';
import { prismaDouble } from '../../../../infrastructure/database/prisma/__tests__/support/prisma-double.helper';

vi.mock('../../../../app/config/app.config', () => ({
  AppConfig: {
    get: () => ({
      CONNECTOR_SERVICE_URL: 'http://connector.test',
      INTER_SERVICE_AUTH_TOKEN: 'token',
    }),
  },
}));

function rate(input: number, output: number): HighlightModelRate {
  return {
    rates: {
      inputPerMillionMicroUsd: input,
      outputPerMillionMicroUsd: output,
      cachedInputPerMillionMicroUsd: null,
      cacheWritePerMillionMicroUsd: null,
      reasoningPerMillionMicroUsd: output,
      costClass: ModelCostClass.STANDARD,
    },
    isPriced: true,
    isFallbackRate: false,
  } as unknown as HighlightModelRate;
}

// $0.50 in and $3 out a million (gemini-3-flash-preview as published).
const FLASH_RATE = rate(500_000, 3_000_000);
const chain = [
  { connector: 'GEMINI', model: 'gemini-3-flash-preview', style: 'OPENAI_COMPAT' as const },
];
const REQUEST = { system: 's', user: 'u', maxTokens: 400 };

describe('LiveModelClient platform cost', () => {
  let answers: Array<{ status: number; body: unknown }>;
  let sent: Array<Record<string, unknown>>;
  let find: ReturnType<typeof vi.fn>;
  let client: LiveModelClient;

  beforeEach(() => {
    answers = [];
    sent = [];
    find = vi.fn(async () => FLASH_RATE);
    client = new LiveModelClient({ find } as unknown as HighlightModelRateClient);
    vi.stubGlobal('fetch', async (url: string, init: { body?: string }) => {
      if (url.includes('/connectors/config')) return Response.json({ apiKey: 'k' });
      sent.push(JSON.parse(init.body ?? '{}') as Record<string, unknown>);
      const answer = answers.shift() ?? { status: 500, body: {} };
      return Response.json(answer.body, { status: answer.status });
    });
  });

  afterEach(() => vi.unstubAllGlobals());

  it('prices the visible and the hidden tokens of a vision reply, once', async () => {
    answers = [{ status: 200, body: GEMINI_VISION_CUT_OFF_REPLY }];

    const reply = await client.complete(chain, { ...REQUEST, imageJpegBase64: 'AAA' });

    // 1171 x $0.50 + (14 + 382) x $3 a million, rounded up by the shared pricing.
    expect(reply.costMicroUsd).toBe(1774);
    expect(find).toHaveBeenCalledWith('GEMINI', 'gemini-3-flash-preview');
  });

  it('asks a thinking model to think less, so the reply is not cut off', async () => {
    answers = [{ status: 200, body: GEMINI_LITE_REPLY }];

    await client.complete(chain, REQUEST);

    expect(sent[0]).toMatchObject({ reasoning_effort: 'minimal', max_tokens: 400 });
  });

  it('gives a Pro model room above the answer budget', async () => {
    answers = [{ status: 200, body: GEMINI_PRO_CUT_OFF_REPLY }];

    await client.complete(
      [{ connector: 'GEMINI', model: 'gemini-3.1-pro-preview', style: 'OPENAI_COMPAT' }],
      REQUEST,
    );

    expect(sent[0]).toMatchObject({ reasoning_effort: 'low', max_tokens: 400 + 2048 });
  });

  it('sends a lite model what it sent before', async () => {
    answers = [{ status: 200, body: GEMINI_LITE_REPLY }];

    await client.complete(
      [{ connector: 'GEMINI', model: 'gemini-3.1-flash-lite', style: 'OPENAI_COMPAT' }],
      REQUEST,
    );

    expect(sent[0]).not.toHaveProperty('reasoning_effort');
    expect(sent[0]?.['max_tokens']).toBe(400);
  });

  it('keeps the cost of a billed attempt that answered nothing, with the next one', async () => {
    answers = [
      { status: 200, body: GEMINI_ONLY_THINKING_REPLY },
      { status: 200, body: GEMINI_LITE_REPLY },
    ];

    const reply = await client.complete([...chain, ...chain], REQUEST);

    // Nothing but thinking: 2171 x 0.5 + 36 x 3 = 1194; then 1171 x 0.5 + 53 x 3 = 745.
    expect(reply.costMicroUsd).toBe(1194 + 745);
  });

  it('carries the cost on the error when no model gave an answer', async () => {
    answers = [{ status: 200, body: GEMINI_ONLY_THINKING_REPLY }];

    await expect(client.complete(chain, REQUEST)).rejects.toMatchObject({
      code: 'EMPTY_REPLY',
      costMicroUsd: 1194,
    });
  });

  it('counts a refused call as 0 and never fails a call because it has no price', async () => {
    answers = [{ status: 400, body: GEMINI_LITE_REPLY }];
    await expect(client.complete(chain, REQUEST)).rejects.toMatchObject({ costMicroUsd: 0 });

    find.mockResolvedValueOnce(null);
    answers = [{ status: 200, body: GEMINI_LITE_REPLY }];
    await expect(client.complete(chain, REQUEST)).resolves.toMatchObject({ costMicroUsd: 0 });
  });

  it('prices an Ollama reply on its own counts, with nothing added', async () => {
    answers = [
      {
        status: 200,
        body: { message: { content: 'ok' }, prompt_eval_count: 1000, eval_count: 200 },
      },
    ];

    const reply = await client.complete(
      [{ connector: 'OLLAMA', model: 'gemma4:31b', style: 'OLLAMA' }],
      REQUEST,
    );

    expect(reply.costMicroUsd).toBe(1100);
    expect(sent[0]).not.toHaveProperty('reasoning_effort');
  });
});

describe('the cost row of a Live analysis call', () => {
  const rows: Array<Record<string, unknown>> = [];
  const tx = {
    liveProviderCost: {
      upsert: async (args: { create: Record<string, unknown> }) => rows.push(args.create),
    },
  };
  const writer = {
    commit: async (_lease: unknown, work: (t: unknown) => unknown) => work(prismaDouble(tx)),
  };
  const context = { lease: { runId: 'run1' } } as never;

  beforeEach(() => rows.splice(0));

  it('holds what the call cost, so the daily budget stop counts it', async () => {
    const council = new LiveCouncilService(writer as never, {} as never);

    await council.recordCost(
      prismaDouble(tx),
      context,
      { content: 'x', connector: 'GEMINI', model: 'm', latencyMs: 1, costMicroUsd: 1774 },
      true,
    );

    expect(rows[0]).toMatchObject({ costMicroUsd: 1774n });
  });

  it('holds the cost of a chain that billed and answered nothing', async () => {
    const council = new LiveCouncilService(
      writer as never,
      {
        complete: async () => {
          throw new LiveModelError('EMPTY_REPLY', 1194);
        },
      } as never,
    );

    await council.callModel(context, chain, { system: 's', user: 'u' });

    expect(rows[0]).toMatchObject({ costMicroUsd: 1194n, succeeded: false });
  });
});
