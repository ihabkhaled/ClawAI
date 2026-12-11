import { describe, expect, it } from 'vitest';

import { chatBaseUrl, createConnectorModelCaller } from '../connector-model-caller';

const ENV = { connectorUrl: 'https://connector-service:4003', serviceToken: 'service-token' };
const CALL = {
  provider: 'GEMINI' as const,
  model: 'gemini-3.1-flash-lite',
  system: 'system',
  user: 'user',
  maxTokens: 100,
};

const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), { status });

function fakeFetch(
  replies: Response[],
  seen: { url: string; init: RequestInit }[] = [],
): typeof fetch {
  return (async (url: URL, init: RequestInit) => {
    seen.push({ url: String(url), init });
    const reply = replies.shift();
    if (reply === undefined) throw new Error('network down');
    return reply;
  }) as unknown as typeof fetch;
}

describe('createConnectorModelCaller', () => {
  it('asks connector-service for the key and calls the provider with it', async () => {
    const seen: { url: string; init: RequestInit }[] = [];
    const call = createConnectorModelCaller(
      ENV,
      fakeFetch(
        [
          json({ apiKey: 'provider-key', baseUrl: null }),
          json({
            choices: [{ message: { content: 'hello' } }],
            usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 40 },
          }),
        ],
        seen,
      ),
    );
    // Thinking tokens (total minus prompt) are billed, so they are counted.
    expect(await call(CALL)).toEqual({ content: 'hello', inputTokens: 10, outputTokens: 30 });
    expect(seen[0]?.url).toBe(
      'https://connector-service:4003/api/v1/internal/connectors/config?provider=GEMINI',
    );
    expect(seen[0]?.init.headers).toEqual({ Authorization: 'Service service-token' });
    expect(seen[1]?.url).toBe(
      'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions',
    );
    expect(seen[1]?.init.redirect).toBe('error');
  });

  it.each([
    ['no connector URL', { ...ENV, connectorUrl: null }, [], 'connector-unavailable'],
    ['connector refuses', ENV, [json({}, 404)], 'connector-unavailable'],
    ['connector has no key', ENV, [json({ apiKey: '' })], 'connector-unavailable'],
    ['provider unreachable', ENV, [json({ apiKey: 'k' })], 'model-unreachable'],
    ['provider refuses', ENV, [json({ apiKey: 'k' }), json({}, 429)], 'model-refused'],
  ])('fails with a code when %s', async (_name, env, replies, code) => {
    await expect(createConnectorModelCaller(env, fakeFetch(replies))(CALL)).rejects.toMatchObject({
      code,
      message: code,
    });
  });

  it('adds the Gemini compatibility path and leaves OpenAI alone', () => {
    expect(chatBaseUrl('GEMINI', 'https://example.test/v1beta/')).toBe(
      'https://example.test/v1beta/openai',
    );
    expect(chatBaseUrl('OPENAI', '')).toBe('https://api.openai.com/v1');
  });
});
