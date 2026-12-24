import { Logger } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AppConfig } from '../../../../app/config/app.config';
import { httpRequest } from '../../../../common/utilities';
import { UnbilledThinkingClient } from '../../clients/unbilled-thinking.client';
import { localOnlyTurnOf, runInLocalOnlyScope } from '../../utilities/local-only-turn.utility';
import { HarnessCouncilService } from '../harness-council.service';
import { ResearchGateService } from '../research-gate.service';
import type * as CommonUtilities from '../../../../common/utilities';

vi.mock('../../../../common/utilities', async (importOriginal) => ({
  ...(await importOriginal<typeof CommonUtilities>()),
  httpRequest: vi.fn(),
}));

const mockedHttpRequest = vi.mocked(httpRequest);

// 2026-12-23: every Ollama Cloud model answered 429 for about 50 minutes and the gate could dial nothing else. The
// admin's list may now end with Gemini, which must run only when every earlier entry failed.
const GEMINI_URL = 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions';
const OLLAMA_URL = 'https://ollama.com/api/chat';
const GEMINI_KEY = 'gem-key-for-the-spec';
const GEMINI_MODEL = 'gemini-3.1-flash-lite';

const LIST = [
  { provider: 'OLLAMA_CLOUD', modelAlias: 'gpt-oss:120b', timeoutMs: 6000, maxTokens: 64 },
  { provider: 'OLLAMA_CLOUD', modelAlias: 'gemma4:31b', timeoutMs: 6000, maxTokens: 64 },
  { provider: 'GEMINI', modelAlias: GEMINI_MODEL, timeoutMs: 6000, maxTokens: 256 },
];

type Sent = { url: string; headers?: Record<string, string>; body?: Record<string, unknown> };

const refused = { ok: false, status: 429, data: { error: 'rate limited' } };
const verdictText = JSON.stringify({ needsWeb: true, reason: 'news today' });
const geminiReply = (
  content: string | null,
  usage: Record<string, number> = { prompt_tokens: 120, completion_tokens: 20, total_tokens: 140 },
): unknown => ({
  ok: true,
  status: 200,
  data: { choices: [{ message: { content }, finish_reason: 'stop' }], usage },
});

describe('ResearchGateService: Gemini is the last backup', () => {
  let ollama: () => unknown;
  let gemini: () => unknown;
  let geminiKey: string;
  let councilMembers: unknown[];
  let record: ReturnType<typeof vi.spyOn>;
  let warnings: string[];

  const sent = (): Sent[] => mockedHttpRequest.mock.calls.map(([request]) => request as Sent);
  const geminiCalls = (): Sent[] => sent().filter((request) => request.url === GEMINI_URL);
  const touchedGemini = (): boolean =>
    sent().some(
      (request) =>
        request.url === GEMINI_URL || request.url.includes('connectors/config?provider=GEMINI'),
    );

  beforeEach(() => {
    vi.clearAllMocks();
    ollama = () => refused;
    gemini = () => geminiReply(verdictText);
    geminiKey = GEMINI_KEY;
    councilMembers = [];
    warnings = [];
    vi.spyOn(AppConfig, 'get').mockReturnValue({
      OLLAMA_SERVICE_URL: 'http://ollama.test',
      ROUTING_SERVICE_URL: 'http://routing.test',
      CONNECTOR_SERVICE_URL: 'http://connector.test',
    } as never);
    record = vi.spyOn(UnbilledThinkingClient.prototype, 'record').mockResolvedValue();
    vi.spyOn(Logger.prototype, 'warn').mockImplementation((message: unknown) => {
      warnings.push(String(message));
    });
    mockedHttpRequest.mockImplementation((async (options: { url: string }) => {
      const { url } = options;
      if (url.includes('/assistant-models/RESEARCH_GATE/candidates')) {
        return { ok: true, status: 200, data: LIST };
      }
      if (url.includes('/assistant-models/HARNESS_COUNCIL/candidates')) {
        return { ok: true, status: 200, data: councilMembers };
      }
      if (url.includes('connectors/config?provider=OLLAMA')) {
        return { ok: true, status: 200, data: { provider: 'OLLAMA', apiKey: 'sk-ollama' } };
      }
      if (url.includes('connectors/config?provider=GEMINI')) {
        return { ok: true, status: 200, data: { provider: 'GEMINI', apiKey: geminiKey } };
      }
      if (url === OLLAMA_URL) {
        return ollama();
      }
      if (url === GEMINI_URL) {
        return gemini();
      }
      throw new Error(`unexpected call to ${url}`);
    }) as never);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('answers needsWeb through Gemini when every Ollama model failed', async () => {
    const verdict = await new ResearchGateService().needsWeb('what is the latest news today');

    expect(verdict).toEqual({ needsWeb: true, reason: 'news today' });
    expect(geminiCalls()).toHaveLength(1);
    const call = geminiCalls()[0];
    // The key travels as a header, never in the address.
    expect(call?.headers?.['Authorization']).toBe(`Bearer ${GEMINI_KEY}`);
    expect(call?.url).not.toContain(GEMINI_KEY);
    expect(call?.body).toMatchObject({
      model: GEMINI_MODEL,
      stream: false,
      temperature: 0,
      response_format: { type: 'json_object' },
      max_tokens: 256,
    });
    // A lite model does not think by default: no effort is sent.
    expect(call?.body).not.toHaveProperty('reasoning_effort');
    // Both Ollama models were tried first, in order.
    const ollamaModels = sent()
      .filter((request) => request.url === OLLAMA_URL)
      .map((request) => request.body?.['model']);
    expect(ollamaModels).toEqual(['gpt-oss:120b', 'gemma4:31b']);
  });

  it('plans through Gemini when every Ollama model failed', async () => {
    gemini = () =>
      geminiReply(
        JSON.stringify({
          action: 'search',
          urls: [],
          query: 'ceasefire news',
          maxPages: 5,
          narration: 'Checking the news.',
        }),
      );

    const plan = await new ResearchGateService().plan('latest ceasefire news');

    expect(plan).toMatchObject({
      action: 'search',
      query: 'ceasefire news',
      decidedBy: GEMINI_MODEL,
    });
    // The planner needs room for a whole plan, not the 64-token yes/no budget.
    expect(geminiCalls()[0]?.body?.['max_tokens']).toBeGreaterThanOrEqual(600);
  });

  it.each([
    [
      'followUpAfterCrawl',
      (gate: ResearchGateService) => gate.followUpAfterCrawl('compare acme', 'Acme sells widgets.'),
      JSON.stringify({ needsSearch: true, query: 'acme rivals', narration: 'Checking rivals.' }),
      (result: unknown) =>
        expect(result).toMatchObject({ needsSearch: true, query: 'acme rivals' }),
    ],
    [
      'gapCheck',
      (gate: ResearchGateService) => gate.gapCheck('compare acme', 'Acme sells widgets.', []),
      JSON.stringify({ done: false, queries: ['acme pricing'], narration: 'More.' }),
      (result: unknown) => expect(result).toMatchObject({ done: false, queries: ['acme pricing'] }),
    ],
    [
      'confirmsPlatformQuestion',
      (gate: ResearchGateService) => gate.confirmsPlatformQuestion('what is this app?'),
      JSON.stringify({ textTask: false, aboutThisApp: false }),
      (result: unknown) => expect(result).toBe(false),
    ],
    [
      'askPlanner',
      (gate: ResearchGateService) => gate.askPlanner('any question', 16, (raw) => raw),
      '{"ok":true}',
      (result: unknown) => expect(result).toBe('{"ok":true}'),
    ],
  ])('%s reaches Gemini after every Ollama model failed', async (_name, run, text, check) => {
    gemini = () => geminiReply(text);

    check(await run(new ResearchGateService()));

    expect(geminiCalls()).toHaveLength(1);
  });

  it('still reaches Gemini for needsWeb when the whole harness council failed first', async () => {
    councilMembers = LIST.slice(0, 2);
    const gate = new ResearchGateService(new HarnessCouncilService());

    const verdict = await gate.needsWeb('what is the latest news today');

    expect(verdict).toEqual({ needsWeb: true, reason: 'news today' });
    expect(geminiCalls()).toHaveLength(1);
    // The council members and the gate's own two Ollama entries all answered 429.
    expect(sent().filter((request) => request.url === OLLAMA_URL)).toHaveLength(4);
  });

  it('never calls Gemini, or reads its key, while an Ollama model answers', async () => {
    ollama = () => ({
      ok: true,
      status: 200,
      data: { message: { content: verdictText } },
    });

    await expect(new ResearchGateService().needsWeb('latest news')).resolves.toMatchObject({
      needsWeb: true,
    });

    expect(touchedGemini()).toBe(false);
    expect(record).not.toHaveBeenCalled();
  });

  it('never calls Gemini when the second Ollama model answers', async () => {
    let asked = 0;
    ollama = () => {
      asked += 1;
      return asked === 1
        ? refused
        : { ok: true, status: 200, data: { message: { content: verdictText } } };
    };

    await new ResearchGateService().needsWeb('latest news');

    expect(touchedGemini()).toBe(false);
  });

  it('ends as it does today when Gemini is down too', async () => {
    gemini = () => ({ ok: false, status: 503, data: {} });
    const gate = new ResearchGateService();

    await expect(gate.needsWeb('hello')).resolves.toEqual({
      needsWeb: false,
      reason: 'no classifier reachable',
      unanswered: true,
    });
    await expect(gate.plan('hello')).resolves.toMatchObject({ action: 'answer', decidedBy: null });
    // Nothing was billed for a refusal, so nothing is recorded.
    expect(record).not.toHaveBeenCalled();
  });

  it('ends as it does today when the Gemini call itself fails', async () => {
    gemini = () => {
      throw new Error(`socket hang up Bearer ${GEMINI_KEY}`);
    };

    await expect(new ResearchGateService().needsWeb('hello')).resolves.toMatchObject({
      needsWeb: false,
      unanswered: true,
    });
    // The provider's own words are never logged, so a key inside them cannot be either.
    expect(warnings.join('\n')).not.toContain(GEMINI_KEY);
    expect(warnings.some((line) => line.includes('on Gemini failed'))).toBe(true);
  });

  it.each([
    ['an empty reply', ''],
    ['no content at all', null],
  ])('moves on from %s and fails closed', async (_name, content) => {
    gemini = () => geminiReply(content);

    await expect(new ResearchGateService().needsWeb('hello')).resolves.toEqual({
      needsWeb: false,
      reason: 'no classifier reachable',
      unanswered: true,
    });
  });

  // The yes/no parser never refuses a reply (it reads garbage as "no web"), so the walk ends on it, as on any model.
  it('reads text that is not JSON as no web, exactly as it does for an Ollama reply', async () => {
    gemini = () => geminiReply('I think you should search the web.');

    await expect(new ResearchGateService().needsWeb('hello')).resolves.toEqual({
      needsWeb: false,
      reason: 'unparseable',
    });
  });

  it("plans nothing from text that is not a plan, and falls back to the user's own words", async () => {
    gemini = () => geminiReply('I think you should search the web.');

    await expect(new ResearchGateService().plan('hello')).resolves.toMatchObject({
      action: 'answer',
      decidedBy: null,
    });
  });

  it('records a billed call whose reply held no text, once, as not answered', async () => {
    gemini = () => geminiReply(null);

    await new ResearchGateService().needsWeb('hello');

    expect(record).toHaveBeenCalledTimes(1);
    expect(record).toHaveBeenCalledWith(expect.objectContaining({ answered: false }));
  });

  it('does not call Gemini, and fails closed, when no Gemini connector key is saved', async () => {
    geminiKey = '';

    await expect(new ResearchGateService().needsWeb('hello')).resolves.toMatchObject({
      needsWeb: false,
      unanswered: true,
    });

    expect(geminiCalls()).toHaveLength(0);
    expect(record).not.toHaveBeenCalled();
    expect(warnings.some((line) => line.includes('no Gemini connector key'))).toBe(true);
  });

  it('records the platform spend once per call, with every billed token', async () => {
    // 140 total = 120 prompt + 20 answer: nothing hidden.
    await new ResearchGateService().needsWeb('what is the latest news today');

    expect(record).toHaveBeenCalledTimes(1);
    expect(record).toHaveBeenCalledWith({
      userId: 'platform:research-gate',
      provider: 'GEMINI',
      model: GEMINI_MODEL,
      thinkingTokens: 20,
      promptTokens: 120,
      promptPaidByPlatform: true,
      context: 'RESEARCH_GATE_BACKUP',
      answered: true,
    });
  });

  it('counts the thinking the provider bills but leaves out of the completion', async () => {
    gemini = () =>
      geminiReply(verdictText, { prompt_tokens: 100, completion_tokens: 20, total_tokens: 520 });

    await new ResearchGateService().needsWeb('what is the latest news today');

    expect(record).toHaveBeenCalledWith(expect.objectContaining({ thinkingTokens: 420 }));
  });

  it('never sends a local-only turn to Gemini, or reads its key', async () => {
    const turn = localOnlyTurnOf('LOCAL_ONLY', 'AUTO', []);

    const gate = new ResearchGateService();
    const verdict = await runInLocalOnlyScope(turn, () => gate.needsWeb('tell me a joke'));
    const plan = await runInLocalOnlyScope(turn, () => gate.plan('tell me a joke'));

    expect(verdict.needsWeb).toBe(false);
    expect(plan.action).toBe('answer');
    expect(touchedGemini()).toBe(false);
    expect(sent().some((request) => request.url === OLLAMA_URL)).toBe(false);
    expect(record).not.toHaveBeenCalled();
  });

  it('sends a model that cannot turn thinking off its lowest effort', async () => {
    mockedHttpRequest.mockImplementationOnce(async () => ({
      ok: true,
      status: 200,
      data: [
        {
          provider: 'GEMINI',
          modelAlias: 'models/gemini-3.5-flash',
          timeoutMs: 6000,
          maxTokens: 64,
        },
      ],
    }));

    await new ResearchGateService().needsWeb('what is the latest news today');

    expect(geminiCalls()[0]?.body).toMatchObject({
      model: 'gemini-3.5-flash',
      reasoning_effort: 'minimal',
    });
  });
});
