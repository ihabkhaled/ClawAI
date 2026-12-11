import { getConnectorPreset } from '@claw/shared-utilities/connector-presets';
import { describe, expect, it } from 'vitest';

import { AI_PROVIDERS, type AiProvider } from '../ai-alerts.constants';
import type { ModelCall } from '../ai-alerts.types';
import { chatBaseUrl, createConnectorModelCaller } from '../connector-model-caller';

const ENV = { connectorUrl: 'https://connector-service:4003', serviceToken: 'service-token' };
const CALL: ModelCall = {
  provider: 'GEMINI',
  model: 'gemini-3.1-flash-lite',
  system: 'system',
  user: 'user',
  maxTokens: 100,
};
const REPLY = { choices: [{ message: { content: 'hello' } }] };
// Built at run time so no secret-shaped literal is committed.
const KEY = ['provider', 'key', 'value'].join('-');

interface Seen {
  url: string;
  init: RequestInit;
}

const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), { status });

function fakeFetch(replies: Response[], seen: Seen[] = []): typeof fetch {
  return (async (url: URL, init: RequestInit) => {
    seen.push({ url: String(url), init });
    const reply = replies.shift();
    if (reply === undefined) throw new Error(`network down for ${KEY}`);
    return reply;
  }) as unknown as typeof fetch;
}

async function ask(config: Record<string, unknown>, call: Partial<ModelCall> = {}): Promise<Seen> {
  const seen: Seen[] = [];
  const caller = createConnectorModelCaller(
    ENV,
    fakeFetch([json({ apiKey: KEY, ...config }), json(REPLY)], seen),
  );
  await caller({ ...CALL, ...call });
  const provider = seen[1];
  if (provider === undefined) throw new Error('the provider was not called');
  return provider;
}

const headersOf = (seen: Seen): Record<string, string> =>
  seen.init.headers as Record<string, string>;
const bodyOf = (seen: Seen): Record<string, unknown> =>
  JSON.parse(String(seen.init.body)) as Record<string, unknown>;

const BUILT_IN = new Map<AiProvider, string>([
  ['OPENAI', 'https://api.openai.com/v1'],
  ['ANTHROPIC', 'https://api.anthropic.com/v1'],
  ['GEMINI', 'https://generativelanguage.googleapis.com/v1beta/openai'],
  ['DEEPSEEK', 'https://api.deepseek.com/v1'],
  ['GROK', 'https://api.x.ai/v1'],
  ['OLLAMA', 'https://ollama.com/v1'],
]);

describe('createConnectorModelCaller', () => {
  it('asks connector-service for the key and calls the provider with it', async () => {
    const seen: Seen[] = [];
    const call = createConnectorModelCaller(
      ENV,
      fakeFetch([json({ apiKey: KEY, baseUrl: null }), json(REPLY)], seen),
    );
    expect(await call(CALL)).toEqual({ content: 'hello' });
    expect(seen[0]?.url).toBe(
      'https://connector-service:4003/api/v1/internal/connectors/config?provider=GEMINI',
    );
    expect(seen[0]?.init.headers).toEqual({ Authorization: 'Service service-token' });
    expect(seen[0]?.init.redirect).toBe('error');
    expect(seen[1]?.url).toBe(
      'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions',
    );
    expect(seen[1]?.init.redirect).toBe('error');
    expect(seen[1]?.init.headers).toMatchObject({ authorization: `Bearer ${KEY}` });
  });

  it.each(AI_PROVIDERS.filter((provider) => provider !== 'CLOUDFLARE'))(
    'has a default https chat endpoint for %s',
    async (provider) => {
      const base = BUILT_IN.get(provider) ?? getConnectorPreset(provider)?.defaultBaseUrl;
      expect(base).toMatch(/^https:/u);
      expect((await ask({}, { provider })).url).toBe(`${base}/chat/completions`);
    },
  );

  it('uses the base URL connector-service resolved, and refuses an unfilled one', async () => {
    const base = 'https://gateway.example.test/accounts/abc/ai/v1';
    expect((await ask({ baseUrl: `${base}/` }, { provider: 'CLOUDFLARE' })).url).toBe(
      `${base}/chat/completions`,
    );
    await expect(ask({}, { provider: 'CLOUDFLARE' })).rejects.toMatchObject({
      code: 'connector-unavailable',
    });
  });

  it.each([
    ['https://ollama.com/api', 'https://ollama.com/v1'],
    ['https://ollama.com', 'https://ollama.com/v1'],
    ['https://ollama.com/v1/', 'https://ollama.com/v1'],
  ])('reaches Ollama cloud on its OpenAI surface from %s', (stored, expected) => {
    expect(chatBaseUrl('OLLAMA', stored)).toBe(expected);
  });

  it('adds the Gemini compatibility path and leaves OpenAI alone', () => {
    expect(chatBaseUrl('GEMINI', 'https://example.test/v1beta/')).toBe(
      'https://example.test/v1beta/openai',
    );
    expect(chatBaseUrl('OPENAI', '')).toBe('https://api.openai.com/v1');
  });

  it('drops the catalogue prefix from a Gemini id and leaves other ids whole', async () => {
    const gemini = await ask({}, { model: 'models/gemini-3.1-flash-lite' });
    expect(bodyOf(gemini)['model']).toBe('gemini-3.1-flash-lite');
    const fireworks = 'accounts/fireworks/models/llama';
    const other = await ask({}, { provider: 'FIREWORKS', model: fireworks });
    expect(bodyOf(other)['model']).toBe(fireworks);
  });

  it('names the output cap the way the provider wants it', async () => {
    expect(bodyOf(await ask({}, { provider: 'OPENAI' }))['max_completion_tokens']).toBe(100);
    expect(bodyOf(await ask({}, { provider: 'MISTRAL' }))['max_tokens']).toBe(100);
  });

  it('names the Anthropic workspace when the connector has one', async () => {
    const seen = await ask({ workspaceId: 'wrkspc_1' }, { provider: 'ANTHROPIC' });
    expect(headersOf(seen)['anthropic-workspace-id']).toBe('wrkspc_1');
    const other = await ask({ workspaceId: 'wrkspc_1' }, { provider: 'OPENAI' });
    expect(headersOf(other)).not.toHaveProperty('anthropic-workspace-id');
  });

  it('sends gateway headers, none of which can replace the key', async () => {
    const seen = await ask({
      gatewayHeaders: {
        'X-Gateway-Id': 'g1',
        Authorization: 'Bearer other',
        'Content-Type': 'text/plain',
        Host: 'elsewhere.test',
        'x-number': 7,
      },
    });
    expect(headersOf(seen)).toEqual({
      'x-gateway-id': 'g1',
      'content-type': 'application/json',
      authorization: `Bearer ${KEY}`,
    });
  });

  it.each([
    'http://api.example.test/v1',
    'http://ollama:11434',
    'HTTP://api.example.test',
    'ftp://api.example.test',
    'api.example.test/v1',
    'https://user:word@api.example.test/v1',
  ])('refuses %s before the key leaves', async (baseUrl) => {
    const seen: Seen[] = [];
    const call = createConnectorModelCaller(
      ENV,
      fakeFetch([json({ apiKey: KEY, baseUrl }), json(REPLY)], seen),
    );
    await expect(call({ ...CALL, provider: 'OPENAI' })).rejects.toMatchObject({
      code: 'connector-unavailable',
    });
    expect(seen).toHaveLength(1);
  });

  it.each([
    ['no connector URL', { ...ENV, connectorUrl: null }, [], 'connector-unavailable'],
    ['no service token', { ...ENV, serviceToken: null }, [], 'connector-unavailable'],
    ['connector refuses', ENV, [json({}, 404)], 'connector-unavailable'],
    ['connector has no key', ENV, [json({ apiKey: '' })], 'connector-unavailable'],
    ['provider unreachable', ENV, [json({ apiKey: KEY })], 'model-unreachable'],
    ['provider refuses', ENV, [json({ apiKey: KEY }), json({}, 429)], 'model-refused'],
  ])('fails with a code and nothing else when %s', async (_name, env, replies, code) => {
    const caller = createConnectorModelCaller(env, fakeFetch(replies));
    const failure: unknown = await caller(CALL).catch((error: unknown) => error);
    expect(failure).toMatchObject({ code, message: code });
    expect(JSON.stringify(failure)).not.toContain(KEY);
    expect((failure as Error).cause).toBeUndefined();
  });
});
