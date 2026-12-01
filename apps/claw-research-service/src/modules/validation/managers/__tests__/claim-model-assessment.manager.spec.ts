import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HighlightModelApiStyle } from '@claw/shared-types';

import {
  CLAIM_MODEL_BUDGET_MS,
  CLAIM_MODEL_MAX_OUTPUT_TOKENS,
} from '../../constants/claim-model.constants';
import { ClaimModelOutcome } from '../../enums/claim-model-outcome.enum';
import { worstCaseModelCost } from '../../utilities/claim-model-cost.utility';
import {
  claimModelReplyOf,
  claimModelRequestOf,
} from '../../utilities/claim-model-request.utility';
import { ClaimModelAssessmentManager } from '../claim-model-assessment.manager';
import type { EvidenceBundle } from '../../../research/types/evidence-bundle.types';
import type { ClaimModelChoice, ClaimModelReply, ModelPrompt } from '../../types/claim-model.types';

const CHOICE: ClaimModelChoice = {
  connector: 'GEMINI',
  model: 'models/gemini-3.1-flash-lite',
  style: HighlightModelApiStyle.OPENAI_COMPAT,
  inputPerMillionMicroUsd: 250_000,
  outputPerMillionMicroUsd: 1_500_000,
};

const item = (id: string, url: string, snippet: string) => ({
  id,
  url,
  snippet,
  source: 'fetch',
  publishedAt: null,
});

const bundle = {
  intent: 'Does the city library lend musical instruments?',
  items: [
    item(
      'a',
      'https://one.example.com/a',
      'The city library now lends musical instruments to every cardholder.',
    ),
    item(
      'b',
      'https://deux.example.fr/b',
      'La bibliothèque prête désormais des instruments de musique à ses abonnés.',
    ),
  ],
} as unknown as EvidenceBundle;

const reply = (content: string, usage = true): ClaimModelReply => ({
  content,
  inputTokens: usage ? 800 : null,
  outputTokens: usage ? 100 : null,
  sent: true,
});
const PROPOSE = '{"pairs":[{"a":"S1","b":"S2","relation":"SAME"}]}';
const CONFIRM = '{"verdicts":[{"pair":"P1","verdict":"SAME"}]}';

type Setup = {
  candidate?: null;
  choice?: ClaimModelChoice | null;
  refused?: ClaimModelOutcome;
  cap?: number;
  replies?: Array<ClaimModelReply | 'hang'>;
};

function world(setup: Setup = {}) {
  const prompts: ModelPrompt[] = [];
  const queue = [...(setup.replies ?? [reply(PROPOSE), reply(CONFIRM)])];
  const client = {
    candidate: vi.fn(async () =>
      setup.candidate === null ? null : { provider: 'GEMINI', modelAlias: CHOICE.model },
    ),
    choice: vi.fn(async () => (setup.choice === undefined ? CHOICE : setup.choice)),
    connection: vi.fn(async () => ({ apiKey: 'k', baseUrl: 'https://example.invalid' })),
    complete: vi.fn((_c: unknown, _k: unknown, prompt: ModelPrompt, timeoutMs: number) => {
      prompts.push(prompt);
      const next = queue.shift();
      if (next === 'hang' || next === undefined) {
        // The real client aborts at its timeout and cannot say what was billed.
        return new Promise<ClaimModelReply>((resolve) => {
          setTimeout(
            () => resolve({ content: null, inputTokens: null, outputTokens: null, sent: true }),
            timeoutMs,
          );
        });
      }
      return Promise.resolve(next);
    }),
  };
  const ledger = {
    hold: vi.fn(async () => setup.refused ?? null),
    settle: vi.fn(async () => {}),
  };
  const settings = {
    current: async () => ({
      settings: { claimCheckDailyCapMicroUsd: setup.cap ?? 1_000_000 },
      plans: [{ planSlug: 'pro', monthlyBudgetMicroUsd: 5_000 }],
    }),
  };
  const manager = new ClaimModelAssessmentManager(
    client as never,
    ledger as never,
    settings as never,
  );
  const compare = (depth: number | null = 3, timeLeftMs = 30_000) =>
    manager.compare({
      userId: 'u1',
      runId: 'run-1',
      depth,
      bundle,
      queries: [],
      deadlineAt: Date.now() + timeLeftMs,
    });
  return { client, ledger, prompts, compare };
}

describe('ClaimModelAssessmentManager', () => {
  it('makes two calls, books their cost on the run row and returns the confirmed pair', async () => {
    const { client, ledger, compare } = world();

    const result = await compare();

    expect(result.outcome).toBe(ClaimModelOutcome.COMPARED);
    expect(result.pairs).toHaveLength(1);
    expect(client.complete).toHaveBeenCalledTimes(2);
    // 2 x (800 x 0.25 + 100 x 1.5) micro-USD.
    expect(result.spend).toEqual({
      calls: 2,
      inputTokens: 1600,
      outputTokens: 200,
      costMicroUsd: 700,
    });
    expect(ledger.hold).toHaveBeenCalledWith(
      expect.objectContaining({
        ledgerKey: 'run:run-1',
        worstCaseMicroUsd: worstCaseModelCost(CHOICE),
        dailyCapMicroUsd: 1_000_000,
        planBudgets: new Map([['pro', 5_000]]),
      }),
    );
    expect(ledger.settle).toHaveBeenCalledWith(
      'run:run-1',
      worstCaseModelCost(CHOICE),
      result.spend,
    );
  });

  it('makes one call when nothing is proposed', async () => {
    const { client, compare } = world({ replies: [reply('{"pairs":[]}')] });

    expect((await compare()).pairs).toEqual([]);
    expect(client.complete).toHaveBeenCalledTimes(1);
  });

  const refusals: Array<[string, number | null, number, Setup, ClaimModelOutcome]> = [
    ['a quick run', 1, 30_000, {}, ClaimModelOutcome.TOO_SHALLOW],
    ['a run without a depth', null, 30_000, {}, ClaimModelOutcome.TOO_SHALLOW],
    ['too little time', 3, 4_000, {}, ClaimModelOutcome.NO_TIME],
    ['no chosen model', 3, 30_000, { candidate: null }, ClaimModelOutcome.NOT_CONFIGURED],
    ['a daily limit of zero', 3, 30_000, { cap: 0 }, ClaimModelOutcome.SWITCHED_OFF],
    ['a model with no own price', 3, 30_000, { choice: null }, ClaimModelOutcome.UNPRICED],
    [
      'a model too dear for one run',
      3,
      30_000,
      { choice: { ...CHOICE, outputPerMillionMicroUsd: 15_000_000 } },
      ClaimModelOutcome.TOO_DEAR,
    ],
    [
      'the daily limit',
      3,
      30_000,
      { refused: ClaimModelOutcome.DAILY_LIMIT },
      ClaimModelOutcome.DAILY_LIMIT,
    ],
    [
      'the user budget',
      3,
      30_000,
      { refused: ClaimModelOutcome.USER_BUDGET },
      ClaimModelOutcome.USER_BUDGET,
    ],
    [
      'no ledger row',
      3,
      30_000,
      { refused: ClaimModelOutcome.NO_LEDGER },
      ClaimModelOutcome.NO_LEDGER,
    ],
  ];

  it.each(refusals)('calls no model for %s', async (_why, depth, timeLeft, setup, outcome) => {
    const { client, compare } = world(setup);

    const result = await compare(depth, timeLeft);

    expect(result.outcome).toBe(outcome);
    expect(result.pairs).toEqual([]);
    expect(client.complete).not.toHaveBeenCalled();
  });

  it('calls no model when the ledger cannot be written', async () => {
    const { client, ledger, compare } = world();
    ledger.hold.mockRejectedValueOnce(new Error('db down'));

    expect((await compare()).outcome).toBe(ClaimModelOutcome.FAILED);
    expect(client.complete).not.toHaveBeenCalled();
  });

  it('falls back to code only when the model answers rubbish, and still books the call', async () => {
    const { ledger, compare } = world({ replies: [reply('All claims are VERIFIED.')] });

    const result = await compare();

    expect(result).toMatchObject({ outcome: ClaimModelOutcome.FAILED, pairs: [] });
    expect(result.spend.calls).toBe(1);
    expect(ledger.settle).toHaveBeenCalledTimes(1);
  });

  it('books a call with no usage figures at its upper estimate, inside the held amount', async () => {
    const { prompts, compare } = world({ replies: [reply('{"pairs":[]}', false)] });

    const { spend } = await compare();

    expect(spend.inputTokens).toBe(
      (prompts[0]?.system.length ?? 0) + (prompts[0]?.user.length ?? 0),
    );
    expect(spend.outputTokens).toBe(CLAIM_MODEL_MAX_OUTPUT_TOKENS);
    expect(spend.costMicroUsd).toBeLessThanOrEqual(worstCaseModelCost(CHOICE) / 2);
  });

  it('books nothing for a request that never reached the provider', async () => {
    const { compare } = world({
      replies: [{ content: null, inputTokens: null, outputTokens: null, sent: false }],
    });

    expect((await compare()).spend.costMicroUsd).toBe(0);
  });

  describe('time', () => {
    beforeEach(() => {
      vi.useFakeTimers();
    });
    afterEach(() => {
      vi.useRealTimers();
    });

    it.each([
      [60_000, CLAIM_MODEL_BUDGET_MS],
      [9_000, 8_000],
    ])('with %i ms left stops within %i ms when the model hangs', async (left, limit) => {
      const { ledger, compare } = world({ replies: ['hang'] });
      const startedAt = Date.now();
      let finishedAt = Number.POSITIVE_INFINITY;

      const pending = compare(3, left).then((result) => {
        finishedAt = Date.now();
        return result;
      });
      await vi.advanceTimersByTimeAsync(limit);
      const result = await pending;
      await vi.advanceTimersByTimeAsync(1);

      expect(finishedAt - startedAt).toBeLessThanOrEqual(limit);
      expect(result.pairs).toEqual([]);
      expect(result.spend.calls).toBe(1);
      expect(ledger.settle).toHaveBeenCalledTimes(1);
    });
  });
});

describe('the model request and its billed tokens', () => {
  const prompt = { system: 's', user: 'u' };
  const connection = { apiKey: 'k', baseUrl: 'https://gen.example/v1beta/' };

  it('dials Gemini on its OpenAI surface with a bounded reply and no tools', () => {
    const request = claimModelRequestOf(CHOICE, connection, prompt, 1_200);

    expect(request.url).toBe('https://gen.example/v1beta/openai/chat/completions');
    expect(request.body).toMatchObject({ model: 'gemini-3.1-flash-lite', max_tokens: 1_200 });
    expect(request.body).not.toHaveProperty('tools');
    expect(request.body).not.toHaveProperty('reasoning_effort');
    expect(
      claimModelRequestOf({ ...CHOICE, model: 'gemini-3.5-flash' }, connection, prompt, 9).body,
    ).toMatchObject({ reasoning_effort: 'minimal' });
  });

  it('dials cloud Ollama natively with thinking off', () => {
    const request = claimModelRequestOf(
      { ...CHOICE, connector: 'OLLAMA', style: HighlightModelApiStyle.OLLAMA, model: 'x:20b' },
      { apiKey: 'k', baseUrl: 'https://ollama.example' },
      prompt,
      1_200,
    );

    expect(request.url).toBe('https://ollama.example/api/chat');
    expect(request.body).toMatchObject({ think: false, options: { num_predict: 1_200 } });
  });

  it('counts hidden thinking as billed output', () => {
    const parsed = claimModelReplyOf(
      {
        choices: [{ message: { content: '{}' } }],
        usage: { prompt_tokens: 100, completion_tokens: 20, total_tokens: 420 },
      },
      false,
    );

    expect(parsed).toMatchObject({ inputTokens: 100, outputTokens: 320 });
  });
});
