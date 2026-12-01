import { Logger } from '@nestjs/common';
import { HighlightModelApiStyle } from '@claw/shared-types';
import { httpRequest } from '@claw/shared-utilities';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ClaimModelClient } from '../claim-model.client';

vi.mock('@claw/shared-utilities', () => ({
  httpRequest: vi.fn(),
  declaredHost: vi.fn((base: string) => new Set([new URL(base).host])),
}));
vi.mock('../../../../app/config/app.config', () => ({
  AppConfig: {
    get: () => ({
      ROUTING_SERVICE_URL: 'http://routing:4004',
      CONNECTOR_SERVICE_URL: 'http://connector:4003',
      INTER_SERVICE_AUTH_TOKEN: 't'.repeat(40),
    }),
  },
}));

const http = vi.mocked(httpRequest);
const KEY = 'connector-key-value';
const RATE = {
  isPriced: true,
  isFallbackRate: false,
  inputPerMillionMicroUsd: 250_000,
  outputPerMillionMicroUsd: 1_500_000,
};
const CHOICE = {
  connector: 'GEMINI',
  model: 'models/m',
  style: HighlightModelApiStyle.OPENAI_COMPAT,
  inputPerMillionMicroUsd: 1,
  outputPerMillionMicroUsd: 1,
};
const CONNECTION = { apiKey: KEY, baseUrl: 'https://gen.example/v1beta' };
const PROMPT = { system: 'fixed', user: 'SECRET-PAGE-TEXT' };

const answer = (data: unknown, ok = true, status = 200): void => {
  http.mockResolvedValue({ ok, status, data });
};

describe('ClaimModelClient', () => {
  const logged: string[] = [];

  beforeEach(() => {
    http.mockReset();
    logged.length = 0;
    vi.spyOn(Logger.prototype, 'warn').mockImplementation((message: unknown) => {
      logged.push(String(message));
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('takes the first model of the role it can dial, with the service token, and caches it', async () => {
    answer([
      { provider: 'ANTHROPIC', modelAlias: 'a' },
      { provider: 'OLLAMA_CLOUD', modelAlias: 'o' },
      { provider: 'GEMINI', modelAlias: 'g' },
    ]);
    const client = new ClaimModelClient();

    expect(await client.candidate(1_000)).toEqual({ provider: 'OLLAMA_CLOUD', modelAlias: 'o' });
    await client.candidate(1_000);

    expect(http).toHaveBeenCalledTimes(1);
    expect(http.mock.calls[0]?.[0]).toMatchObject({
      url: 'http://routing:4004/api/v1/internal/assistant-models/RESEARCH_VALIDATION/candidates',
      headers: { Authorization: `Service ${'t'.repeat(40)}` },
    });
  });

  it.each([
    ['an empty role', [], true],
    ['only models it cannot dial', [{ provider: 'ANTHROPIC', modelAlias: 'a' }], true],
    ['a refusal from routing', { message: 'no' }, false],
  ])('has no model for %s', async (_why, data, ok) => {
    answer(data, ok);

    expect(await new ClaimModelClient().candidate(1_000)).toBeNull();
  });

  it('prices a model by its own published rate under the connector name', async () => {
    answer(RATE);

    const choice = await new ClaimModelClient().choice(
      { provider: 'OLLAMA_CLOUD', modelAlias: 'x:20b' },
      1_000,
    );

    expect(choice).toMatchObject({ connector: 'OLLAMA', style: HighlightModelApiStyle.OLLAMA });
    expect(http.mock.calls[0]?.[0].url).toContain('/router-models/costs/OLLAMA/x%3A20b');
  });

  it.each([
    ['a stand-in rate', { ...RATE, isFallbackRate: true }],
    ['no price', { ...RATE, isPriced: false }],
    ['a missing output rate', { ...RATE, outputPerMillionMicroUsd: null }],
    ['an unreadable answer', 'oops'],
  ])('refuses a model with %s', async (_why, data) => {
    answer(data);

    expect(
      await new ClaimModelClient().choice({ provider: 'GEMINI', modelAlias: 'm' }, 1_000),
    ).toBeNull();
  });

  it('reads the connector key, with the default address when none is set', async () => {
    answer({ apiKey: KEY, baseUrl: null });

    expect(await new ClaimModelClient().connection('GEMINI', 1_000)).toEqual({
      apiKey: KEY,
      baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    });
  });

  it('allows only the connector host and sends the key as a header', async () => {
    answer({ choices: [{ message: { content: '{}' } }] });

    await new ClaimModelClient().complete(CHOICE, CONNECTION, PROMPT, 5_000);

    const sent = http.mock.calls[0]?.[0];
    expect(sent?.url).toBe('https://gen.example/v1beta/openai/chat/completions');
    expect(sent?.url).not.toContain(KEY);
    expect(sent?.allowedHosts).toEqual(new Set(['gen.example']));
    expect(sent?.timeoutMs).toBe(5_000);
    expect(sent?.headers).toEqual({ Authorization: `Bearer ${KEY}` });
  });

  it('counts a refused request as unbilled and a lost answer as possibly billed', async () => {
    const client = new ClaimModelClient();

    answer({ error: PROMPT.user }, false, 429);
    expect((await client.complete(CHOICE, CONNECTION, PROMPT, 5_000)).sent).toBe(false);

    http.mockRejectedValue(new Error('This operation was aborted'));
    expect((await client.complete(CHOICE, CONNECTION, PROMPT, 5_000)).sent).toBe(true);

    http.mockRejectedValue(new TypeError('fetch failed', { cause: { code: 'ENOTFOUND' } }));
    expect((await client.complete(CHOICE, CONNECTION, PROMPT, 5_000)).sent).toBe(false);

    expect(logged.join(' ')).not.toMatch(/SECRET-PAGE-TEXT|connector-key-value/u);
  });
});
