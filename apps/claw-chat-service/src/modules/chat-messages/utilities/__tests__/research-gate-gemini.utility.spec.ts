import { describe, expect, it } from 'vitest';

import {
  buildGeminiGateRequestBody,
  geminiGateModel,
  readGeminiGateReply,
  resolveGeminiGateBaseUrl,
} from '../research-gate-gemini.utility';

const candidate = (modelAlias: string, maxTokens = 64) => ({
  provider: 'GEMINI',
  modelAlias,
  timeoutMs: 6000,
  maxTokens,
});

describe('resolveGeminiGateBaseUrl', () => {
  it.each([
    ['', 'https://generativelanguage.googleapis.com/v1beta/openai'],
    [undefined, 'https://generativelanguage.googleapis.com/v1beta/openai'],
    [
      'https://generativelanguage.googleapis.com/v1beta',
      'https://generativelanguage.googleapis.com/v1beta/openai',
    ],
    [
      'https://generativelanguage.googleapis.com/v1beta/openai/',
      'https://generativelanguage.googleapis.com/v1beta/openai',
    ],
    ['https://gateway.example/gemini', 'https://gateway.example/gemini/openai'],
  ])('reaches the compatible surface from %s', (stored, expected) => {
    expect(resolveGeminiGateBaseUrl(stored)).toBe(expected);
  });
});

describe('geminiGateModel', () => {
  it('drops the catalogue prefix and keeps a bare name', () => {
    expect(geminiGateModel('models/gemini-3.1-flash-lite')).toBe('gemini-3.1-flash-lite');
    expect(geminiGateModel('gemini-3.1-flash-lite')).toBe('gemini-3.1-flash-lite');
  });
});

describe('buildGeminiGateRequestBody', () => {
  it('asks for JSON, temperature zero and no stream, at the larger of the two ceilings', () => {
    expect(buildGeminiGateRequestBody(candidate('gemini-3.1-flash-lite', 256), 'q', 64)).toEqual({
      model: 'gemini-3.1-flash-lite',
      messages: [{ role: 'user', content: 'q' }],
      stream: false,
      temperature: 0,
      max_tokens: 256,
      response_format: { type: 'json_object' },
    });
    expect(
      buildGeminiGateRequestBody(candidate('gemini-3.1-flash-lite', 64), 'q', 600),
    ).toMatchObject({ max_tokens: 600 });
  });

  it.each([
    ['gemini-2.5-flash', 'none'],
    ['gemini-3.5-flash', 'minimal'],
    ['gemini-3.7-flash', 'low'],
  ])('turns thinking down for %s so it cannot eat the small ceiling', (model, effort) => {
    expect(buildGeminiGateRequestBody(candidate(model), 'q', 64)).toMatchObject({
      reasoning_effort: effort,
      max_tokens: 64,
    });
  });

  it('gives a model that cannot turn thinking off the room the shared table names', () => {
    const body = buildGeminiGateRequestBody(candidate('gemini-3.1-pro-preview'), 'q', 64);

    expect(body).toMatchObject({ reasoning_effort: 'low' });
    expect(body.max_tokens).toBe(64 + 2048);
  });

  it('leaves a lite model alone: it does not think by default', () => {
    expect(
      buildGeminiGateRequestBody(candidate('gemini-3.5-flash-lite'), 'q', 64),
    ).not.toHaveProperty('reasoning_effort');
  });
});

describe('readGeminiGateReply', () => {
  it('reads the text and the billed tokens, hidden thinking included', () => {
    expect(
      readGeminiGateReply({
        choices: [{ message: { content: ' {"a":1} ' }, finish_reason: 'stop' }],
        usage: { prompt_tokens: 100, completion_tokens: 20, total_tokens: 220 },
      }),
    ).toEqual({
      text: '{"a":1}',
      promptTokens: 100,
      billedOutputTokens: 120,
    });
  });

  it.each([
    ['an empty text', { choices: [{ message: { content: '  ' }, finish_reason: 'length' }] }],
    ['a null text', { choices: [{ message: { content: null } }] }],
    ['no choices', { choices: [] }],
    ['a body that is not a reply', 'nope'],
    ['a null body', null],
  ])('reads %s as no text', (_name, data) => {
    expect(readGeminiGateReply(data).text).toBeNull();
  });

  it('reads no tokens when the provider reported none', () => {
    expect(readGeminiGateReply({ choices: [{ message: { content: 'x' } }] })).toMatchObject({
      promptTokens: 0,
      billedOutputTokens: 0,
    });
  });
});
