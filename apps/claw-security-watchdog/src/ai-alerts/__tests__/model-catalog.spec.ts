import { describe, expect, it } from 'vitest';

import { createModelCatalogCheck } from '../model-catalog';

const ENV = { connectorUrl: 'https://connector-service:4003', serviceToken: 'service-token' };
const CHOICE = { provider: 'OPENROUTER' as const, model: 'meta-llama/llama-3.3-70b:free' };

interface Seen {
  url: string;
  init: RequestInit;
}

function fakeFetch(reply: Response | null, seen: Seen[] = []): typeof fetch {
  return (async (url: URL, init: RequestInit) => {
    seen.push({ url: String(url), init });
    if (reply === null) throw new Error('network down');
    return reply;
  }) as unknown as typeof fetch;
}

const json = (body: unknown, status = 201): Response =>
  new Response(JSON.stringify(body), { status });

describe('createModelCatalogCheck', () => {
  it('asks connector-service with the service token', async () => {
    const seen: Seen[] = [];
    const check = createModelCatalogCheck(ENV, fakeFetch(json({ valid: [CHOICE] }), seen));
    expect(await check(CHOICE)).toBe(true);
    expect(seen[0]?.url).toBe(
      'https://connector-service:4003/api/v1/internal/connectors/models/validate-exposed',
    );
    expect(seen[0]?.init).toMatchObject({
      method: 'POST',
      redirect: 'error',
      headers: { Authorization: 'Service service-token', 'content-type': 'application/json' },
      body: JSON.stringify({ pairs: [CHOICE] }),
    });
  });

  it.each([[[]], [[{ provider: 'OPENAI', model: CHOICE.model }]]])(
    'says no when the pair is not among the offered ones %#',
    async (valid) => {
      expect(await createModelCatalogCheck(ENV, fakeFetch(json({ valid })))(CHOICE)).toBe(false);
    },
  );

  it.each([
    ['the call fails', ENV, null],
    ['it answers an error', ENV, json({}, 500)],
    ['the reply has no list', ENV, json({ ok: true })],
    ['the reply is not JSON', ENV, new Response('<html>', { status: 200 })],
    ['there is no connector URL', { ...ENV, connectorUrl: null }, json({ valid: [CHOICE] })],
    ['there is no service token', { ...ENV, serviceToken: null }, json({ valid: [CHOICE] })],
  ])('cannot say when %s', async (_name, env, reply) => {
    expect(await createModelCatalogCheck(env, fakeFetch(reply))(CHOICE)).toBeNull();
  });
});
