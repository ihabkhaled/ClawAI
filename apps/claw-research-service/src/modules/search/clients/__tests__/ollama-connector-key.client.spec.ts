import { Logger } from '@nestjs/common';
import { httpRequest } from '@claw/shared-utilities';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { OllamaConnectorKeyClient } from '../ollama-connector-key.client';

vi.mock('@claw/shared-utilities', () => ({
  httpRequest: vi.fn(),
  declaredHost: vi.fn(() => new Set(['connector:4003'])),
}));
vi.mock('../../../../app/config/app.config', () => ({
  AppConfig: {
    get: () => ({
      CONNECTOR_SERVICE_URL: 'http://connector:4003',
      INTER_SERVICE_AUTH_TOKEN: 't'.repeat(40),
    }),
  },
}));

const http = vi.mocked(httpRequest);
const KEY = 'ollama-connector-key-value';

describe('OllamaConnectorKeyClient', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-29T12:00:00Z'));
    http.mockReset();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  const answer = (data: unknown, ok = true, status = 200): void => {
    http.mockResolvedValue({ ok, status, data });
  };

  it('asks connector-service with the service token and returns the cloud key', async () => {
    answer({ provider: 'OLLAMA', apiKey: KEY, baseUrl: 'https://ollama.com/api' });

    await expect(new OllamaConnectorKeyClient().getCloudApiKey()).resolves.toBe(KEY);
    expect(http).toHaveBeenCalledWith(
      expect.objectContaining({
        url: 'http://connector:4003/api/v1/internal/connectors/config?provider=OLLAMA',
        headers: { Authorization: `Service ${'t'.repeat(40)}` },
      }),
    );
  });

  it.each([
    ['a local server', { apiKey: KEY, baseUrl: 'http://ollama:11434' }],
    ['another host', { apiKey: KEY, baseUrl: 'https://ollama.example.test' }],
    ['no key', { baseUrl: 'https://ollama.com' }],
  ])('gives nothing for a connector with %s', async (_label, data) => {
    answer(data);

    await expect(new OllamaConnectorKeyClient().getCloudApiKey()).resolves.toBeUndefined();
  });

  it('gives nothing when there is no connector, and never throws on an outage', async () => {
    answer({ message: 'not found' }, false, 404);
    await expect(new OllamaConnectorKeyClient().getCloudApiKey()).resolves.toBeUndefined();

    http.mockRejectedValue(new Error('ECONNREFUSED'));
    await expect(new OllamaConnectorKeyClient().getCloudApiKey()).resolves.toBeUndefined();
  });

  it('asks again only after the cache expires, and never logs the key', async () => {
    const logged: string[] = [];
    for (const level of ['log', 'warn', 'debug', 'error'] as const) {
      vi.spyOn(Logger.prototype, level).mockImplementation((message: unknown) => {
        logged.push(String(message));
      });
    }
    answer({ apiKey: KEY });
    const client = new OllamaConnectorKeyClient();

    await client.getCloudApiKey();
    await client.getCloudApiKey();
    expect(http).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(60_001);
    await client.getCloudApiKey();
    expect(http).toHaveBeenCalledTimes(2);
    expect(logged.join(' ')).not.toContain(KEY);
  });
});
