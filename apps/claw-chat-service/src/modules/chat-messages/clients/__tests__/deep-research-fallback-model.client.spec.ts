import { vi } from 'vitest';

import { DeepResearchFallbackModelClient } from '../deep-research-fallback-model.client';

const http = vi.hoisted(() => vi.fn());
const exposed = vi.hoisted(() => vi.fn());

vi.mock('../../../../common/utilities', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  httpRequest: http,
  buildInterServiceAuthHeader: () => 'Bearer t',
}));
vi.mock('../../../../app/config/app.config', () => ({
  AppConfig: { get: () => ({ ROUTING_SERVICE_URL: 'http://routing.test' }) },
}));
vi.mock('../model-exposure.client', () => ({
  ModelExposureClient: class {
    isExposed = exposed;
  },
}));

const list = [
  { provider: 'OLLAMA_CLOUD', modelAlias: 'one', timeoutMs: 1, maxTokens: 1 },
  { provider: 'GEMINI', modelAlias: 'two', timeoutMs: 1, maxTokens: 1 },
];

function build(allowed: (provider: string, model: string) => boolean = () => true) {
  const access = {
    assertRoutedAgentModel: vi.fn((_u: string, p: string, m: string) =>
      allowed(p, m) ? Promise.resolve() : Promise.reject(new Error('plan')),
    ),
  };
  return { access, client: new DeepResearchFallbackModelClient(access as never) };
}

describe('DeepResearchFallbackModelClient', () => {
  beforeEach(() => {
    http.mockReset().mockResolvedValue({ ok: true, status: 200, data: list });
    exposed.mockReset().mockResolvedValue(true);
  });

  it('answers the first listed writer in chat-service provider names', async () => {
    await expect(build().client.resolve('u', null)).resolves.toEqual({
      provider: 'OLLAMA',
      model: 'one',
    });
    expect(http.mock.calls[0]?.[0].url).toBe(
      'http://routing.test/api/v1/internal/assistant-models/DEEP_RESEARCH_WRITER/candidates',
    );
  });

  it('chooses without bought credit; the usual model the user named keeps it', async () => {
    const t = build();
    await t.client.resolve('u', null);
    expect(t.access.assertRoutedAgentModel).toHaveBeenLastCalledWith('u', 'OLLAMA', 'one', {});
    await t.client.isUsable('u', { provider: 'GEMINI', model: 'two' });
    expect(t.access.assertRoutedAgentModel).toHaveBeenLastCalledWith(
      'u',
      'GEMINI',
      'two',
      undefined,
    );
  });

  it('skips the model that already failed', async () => {
    await expect(
      build().client.resolve('u', { provider: 'OLLAMA', model: 'one' }),
    ).resolves.toEqual({ provider: 'GEMINI', model: 'two' });
  });

  it('skips a model the user plan may not use and one that is no longer offered', async () => {
    exposed.mockImplementation((_p: string, m: string) => Promise.resolve(m !== 'one'));
    const t = build((_p, m) => m !== 'two');
    await expect(t.client.resolve('u', null)).resolves.toBeNull();
  });

  it('answers null when the admin list is empty or routing-service is down, never a guess', async () => {
    http.mockResolvedValue({ ok: true, status: 200, data: [] });
    await expect(build().client.resolve('u', null)).resolves.toBeNull();
    http.mockRejectedValue(new Error('down'));
    await expect(
      new DeepResearchFallbackModelClient({ assertRoutedAgentModel: vi.fn() } as never).resolve(
        'u',
        null,
      ),
    ).resolves.toBeNull();
  });

  it('keeps the last list when routing-service has a blip, and reads the list once a minute', async () => {
    const t = build();
    await t.client.resolve('u', null);
    http.mockRejectedValue(new Error('down'));
    await expect(t.client.resolve('u', null)).resolves.toEqual({
      provider: 'OLLAMA',
      model: 'one',
    });
    expect(http).toHaveBeenCalledTimes(1);
  });

  it('lists every usable writer except the one given, and tells whether one model is usable', async () => {
    const { client } = build((_p, m) => m !== 'two');

    await expect(client.usableWriters('u', null)).resolves.toEqual([
      { provider: 'OLLAMA', model: 'one' },
    ]);
    await expect(client.isUsable('u', { provider: 'GEMINI', model: 'two' })).resolves.toBe(false);
    await expect(
      build().client.usableWriters('u', { provider: 'OLLAMA', model: 'one' }),
    ).resolves.toEqual([{ provider: 'GEMINI', model: 'two' }]);
  });
});
