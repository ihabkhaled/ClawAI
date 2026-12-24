import { vi } from 'vitest';

import { askDecision } from '../gemini-decision.client';
import {
  DecisionNoAnswerReason,
  DecisionOutcomeStatus,
  DecisionQuestionKind,
} from '../media-judge.enums';
import type { DecisionLimits, DecisionQuestion } from '../media-judge.types';

const http = vi.hoisted(() => ({ httpPost: vi.fn() }));

vi.mock('@common/utilities', () => http);

const config = {
  baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai/',
  apiKey: 'test-key',
};
const limits: DecisionLimits = {
  timeoutMs: 4000,
  maxInputBytes: 1024,
  maxQuestions: 10,
  microUsdPerMillionInputTokens: 100_000,
};
const yesNo: DecisionQuestion = {
  key: 'on_topic',
  kind: DecisionQuestionKind.YES_NO,
  instructions: 'Does it show a cat?',
};
const score: DecisionQuestion = {
  key: 'quality',
  kind: DecisionQuestionKind.SCORE,
  instructions: 'How sharp?',
  levels: ['bad', 'fine', 'great'],
};
const text = [{ kind: 'text' as const, text: 'a cat on a sofa' }];

beforeEach(() => {
  http.httpPost.mockReset();
});

describe('askDecision', () => {
  it('sends the wire body to /v1beta/decisions with the key header', async () => {
    http.httpPost.mockResolvedValue({
      answers: {
        on_topic: { type: 'noul', noul: 0.9, confidence: 0.8 },
        quality: { type: 'score', score: 1.4, confidence: 0.7 },
      },
      usage: { total_input_tokens: 2_500_000 },
    });
    const outcome = await askDecision(config, [yesNo, score], text, limits);
    const [url, body, options] = http.httpPost.mock.calls[0] as [
      string,
      { model: string; questions: Record<string, { type: string; criteria?: unknown }> },
      { headers: Record<string, string>; timeout: number },
    ];
    expect(url).toBe('https://generativelanguage.googleapis.com/v1beta/decisions');
    expect(body.model).toBe('gemini-decision-2');
    expect(body.questions.on_topic?.type).toBe('noul');
    expect(body.questions.quality?.criteria).toEqual(['bad', 'fine', 'great']);
    expect(options.headers['x-goog-api-key']).toBe('test-key');
    expect(options.timeout).toBe(4000);
    expect(outcome).toEqual({
      status: DecisionOutcomeStatus.ANSWERED,
      answers: [
        { key: 'on_topic', kind: DecisionQuestionKind.YES_NO, yes: 0.9, confidence: 0.8 },
        { key: 'quality', kind: DecisionQuestionKind.SCORE, score: 1.4, confidence: 0.7 },
      ],
      cost: { inputTokens: 2_500_000, costMicroUsd: 250_000 },
    });
  });

  it('reports no cost in dollars when no price is given', async () => {
    http.httpPost.mockResolvedValue({
      answers: { on_topic: { type: 'noul', noul: 0.1, confidence: 0.9 } },
      usage: { total_input_tokens: 10 },
    });
    const outcome = await askDecision(config, [yesNo], text, {
      ...limits,
      microUsdPerMillionInputTokens: null,
    });
    expect(outcome).toMatchObject({ cost: { inputTokens: 10, costMicroUsd: null } });
  });

  it.each([
    ['no connector', null, [yesNo], text],
    ['no questions', config, [], text],
    ['no input', config, [yesNo], []],
    ['bad key', config, [{ ...yesNo, key: 'has space' }], text],
    [
      'too many questions',
      config,
      Array.from({ length: 11 }, (_, i) => ({ ...yesNo, key: `q${String(i)}` })),
      text,
    ],
    ['one score level', config, [{ ...score, levels: ['only'] }], text],
    ['too many bytes', config, [yesNo], [{ kind: 'text' as const, text: 'x'.repeat(2000) }]],
    [
      'bad image type',
      config,
      [yesNo],
      [{ kind: 'image' as const, bytes: Buffer.from('a'), mimeType: 'image/gif' }],
    ],
  ])('answers nothing for %s and never calls the vendor', async (_name, cfg, questions, inputs) => {
    const outcome = await askDecision(cfg, questions, inputs, limits);
    expect(outcome.status).toBe(DecisionOutcomeStatus.NO_ANSWER);
    expect(http.httpPost).not.toHaveBeenCalled();
  });

  it('answers nothing on a timeout', async () => {
    http.httpPost.mockRejectedValue({ code: 'ECONNABORTED' });
    expect(await askDecision(config, [yesNo], text, limits)).toEqual({
      status: DecisionOutcomeStatus.NO_ANSWER,
      reason: DecisionNoAnswerReason.TIMEOUT,
    });
  });

  it('marks a vendor safety block', async () => {
    http.httpPost.mockRejectedValue({
      response: { status: 400, data: { error: { code: 'image_safety' } } },
    });
    expect(await askDecision(config, [yesNo], text, limits)).toMatchObject({
      reason: DecisionNoAnswerReason.SAFETY_BLOCKED,
    });
  });

  it('answers nothing on any other provider failure', async () => {
    http.httpPost.mockRejectedValue(new Error('boom'));
    expect(await askDecision(config, [yesNo], text, limits)).toMatchObject({
      reason: DecisionNoAnswerReason.PROVIDER_ERROR,
    });
  });

  it('answers nothing when an answer is missing, mistyped or out of range', async () => {
    http.httpPost.mockResolvedValue({
      answers: {
        on_topic: { type: 'noul', noul: 1.5, confidence: 0.8 },
        quality: { type: 'score', score: 1, confidence: 0.7 },
      },
    });
    expect(await askDecision(config, [yesNo, score], text, limits)).toMatchObject({
      reason: DecisionNoAnswerReason.BAD_RESPONSE,
    });
    http.httpPost.mockResolvedValue({ answers: {} });
    expect(await askDecision(config, [yesNo], text, limits)).toMatchObject({
      reason: DecisionNoAnswerReason.BAD_RESPONSE,
    });
  });
});
