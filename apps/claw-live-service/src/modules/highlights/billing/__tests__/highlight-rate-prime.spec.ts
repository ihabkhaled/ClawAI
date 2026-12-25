import { beforeEach, describe, expect, it, vi } from 'vitest';

import { HighlightModelRateClient } from '../clients/highlight-model-rate.client';

const httpRequest = vi.hoisted(() => vi.fn());
vi.mock('@claw/shared-utilities', async (original) => ({ ...(await original()), httpRequest }));
vi.mock('../../../../app/config/app.config', () => ({
  AppConfig: {
    get: () => ({
      ROUTING_SERVICE_URL: 'http://routing.invalid',
      INTER_SERVICE_AUTH_TOKEN: 'made-up',
    }),
  },
}));

const snapshot = (model: string) => ({
  provider: 'OPENAI',
  model,
  version: 1,
  currency: 'USD',
  inputPerMillionMicroUsd: 1,
  outputPerMillionMicroUsd: 2,
  cachedInputPerMillionMicroUsd: null,
  cacheWritePerMillionMicroUsd: null,
  reasoningPerMillionMicroUsd: null,
  imagePerUnitMicroUsd: null,
  audioPerUnitMicroUsd: null,
  videoPerUnitMicroUsd: null,
  toolCallPerUnitMicroUsd: null,
  searchCallPerUnitMicroUsd: null,
  costClass: 'CHEAP',
  isAdminOverride: false,
  effectiveFrom: '1970-01-01T00:00:00.000Z',
  lastVerifiedAt: null,
  source: 'SEED',
  isPriced: true,
});
const picks = Array.from({ length: 450 }, (_, i) => ({
  provider: 'OPENAI',
  model: `made-up-${String(i)}`,
}));

describe('HighlightModelRateClient.prime', () => {
  beforeEach(() => {
    httpRequest.mockReset();
  });

  it('asks once per batch and then answers from the cache', async () => {
    httpRequest.mockImplementation(async ({ body }: { body: { models: { model: string }[] } }) => ({
      ok: true,
      status: 201,
      data: body.models.map(({ model }) => snapshot(model)),
    }));
    const client = new HighlightModelRateClient();

    await client.prime(picks);
    const rates = await Promise.all(picks.map((p) => client.find(p.provider, p.model)));

    expect(httpRequest).toHaveBeenCalledTimes(3);
    expect(rates.every((rate) => rate?.isPriced === true)).toBe(true);
  });

  it('falls back to one request per model when the route is missing', async () => {
    httpRequest
      .mockResolvedValueOnce({ ok: false, status: 404, data: {} })
      .mockResolvedValue({ ok: true, status: 200, data: snapshot('made-up-0') });
    const client = new HighlightModelRateClient();

    await client.prime(picks.slice(0, 1));

    await expect(client.find('OPENAI', 'made-up-0')).resolves.toMatchObject({ isPriced: true });
    expect(httpRequest).toHaveBeenCalledTimes(2);
  });
});
