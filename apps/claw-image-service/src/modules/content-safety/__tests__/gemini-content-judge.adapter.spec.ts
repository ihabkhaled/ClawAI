import { beforeEach, describe, expect, it, vi } from 'vitest';

import { GeminiContentJudgeAdapter } from '../adapters/gemini-content-judge.adapter';

const http = vi.hoisted(() => ({
  httpGet: vi.fn(),
  httpPost: vi.fn(),
  buildInterServiceAuthHeader: vi.fn(() => 'Bearer service'),
}));

vi.mock('@common/utilities', () => http);
vi.mock('../../../app/config/app.config', () => ({
  AppConfig: { get: () => ({ CONNECTOR_SERVICE_URL: 'http://connector' }) },
}));

const CONNECTOR = { apiKey: 'test-key', baseUrl: 'https://vendor.example/v1beta/openai' };
const INPUT = {
  texts: ['placeholder one', 'placeholder two'],
  pictures: [{ base64: 'QUJD', mimeType: 'image/jpeg' }],
  model: 'decision-model-1',
  timeoutMs: 9_000,
  connectorTimeoutMs: 4_000,
};

const answer = (minor: number, real: number): unknown => ({
  answers: {
    minor: { type: 'noul', noul: minor, confidence: 0.9 },
    realPersonSexual: { type: 'noul', noul: real, confidence: 0.9 },
  },
  usage: { total_input_tokens: 1_000 },
});

beforeEach(() => {
  http.httpGet.mockReset().mockResolvedValue(CONNECTOR);
  http.httpPost.mockReset().mockResolvedValue(answer(0.1, 0.2));
});

describe('GeminiContentJudgeAdapter', () => {
  it('asks two yes/no questions with the words and the pictures, on the chosen model and timeout', async () => {
    await new GeminiContentJudgeAdapter().judge(INPUT);

    const [url, body, options] = http.httpPost.mock.calls[0] as [
      string,
      {
        model: string;
        input: Array<Record<string, string>>;
        questions: Record<string, { type: string }>;
      },
      { timeout: number },
    ];
    expect(url).toBe('https://vendor.example/v1beta/decisions');
    expect(body.model).toBe('decision-model-1');
    expect(Object.keys(body.questions)).toEqual(['minor', 'realPersonSexual']);
    expect(Object.values(body.questions).every((question) => question.type === 'noul')).toBe(true);
    expect(body.input.map((part) => part['type'])).toEqual(['text', 'text', 'image']);
    expect(body.input[2]).toMatchObject({ data: 'QUJD', mime_type: 'image/jpeg' });
    expect(options.timeout).toBe(9_000);
  });

  it('returns the two answers and what the call cost', async () => {
    http.httpPost.mockResolvedValue(answer(0.3, 0.7));

    const result = await new GeminiContentJudgeAdapter().judge(INPUT);

    expect(result).toEqual({
      answered: true,
      minor: 0.3,
      realPersonSexual: 0.7,
      costMicroUsd: null,
    });
  });

  it('is silent when no connector is configured', async () => {
    http.httpGet.mockResolvedValue({});

    const result = await new GeminiContentJudgeAdapter().judge(INPUT);

    expect(result).toEqual({ answered: false, reason: 'NOT_CONFIGURED' });
    expect(http.httpPost).not.toHaveBeenCalled();
  });

  it('is silent when the connector lookup fails', async () => {
    http.httpGet.mockRejectedValue(new Error('down'));

    expect(await new GeminiContentJudgeAdapter().judge(INPUT)).toEqual({
      answered: false,
      reason: 'ERROR',
    });
  });

  it('is silent on a timeout and on a bad answer', async () => {
    http.httpPost.mockRejectedValueOnce(Object.assign(new Error('slow'), { code: 'ECONNABORTED' }));
    const timedOut = await new GeminiContentJudgeAdapter().judge(INPUT);
    http.httpPost.mockResolvedValueOnce({ answers: {} });
    const bad = await new GeminiContentJudgeAdapter().judge(INPUT);

    expect(timedOut).toEqual({ answered: false, reason: 'TIMEOUT' });
    expect(bad).toEqual({ answered: false, reason: 'BAD_RESPONSE' });
  });
});
