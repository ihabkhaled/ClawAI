import { type Mock, vi } from 'vitest';
import { BillingErrorCode, PaygSurface } from '@claw/shared-types';

import { PaygMeter } from '../payg-meter';
import type { PaygHold, PaygPlatformCostInput } from '../payg-meter.types';
import { PAYG_TOOL_COST_MICRO_USD_MAX } from '../payg-money.constants';

/** The wire contract's money rows: tool fees, `platform-cost` and `may-start`, each over a stubbed fetch. */
const BASE = 'https://auth.test/api/v1/internal/credit';

const meter = (): PaygMeter =>
  new PaygMeter({ authServiceUrl: 'https://auth.test/', interServiceToken: 'tok' });

function respondWith(status: number, body?: unknown): Mock {
  const stub = vi.fn().mockResolvedValue({
    status,
    ok: status >= 200 && status < 300,
    json: () => (body === undefined ? Promise.reject(new Error('empty')) : Promise.resolve(body)),
  });
  globalThis.fetch = stub as unknown as typeof fetch;
  return stub;
}

function noAnswer(): Mock {
  const stub = vi.fn().mockRejectedValue(new Error('ECONNREFUSED'));
  globalThis.fetch = stub as unknown as typeof fetch;
  return stub;
}

const sentBody = (stub: Mock): Record<string, unknown> =>
  JSON.parse((stub.mock.calls[0]?.[1] as { body: string }).body) as Record<string, unknown>;

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
  vi.useRealTimers();
});

const reserveInput = {
  userId: 'u1',
  requestId: 'r1',
  provider: 'OPENAI',
  model: 'm',
  surface: PaygSurface.CHAT,
  promptTokens: 10,
  requestedMaxOutputTokens: 100,
};

const HOLD: PaygHold = {
  metered: true,
  maxOutputTokens: 100,
  clamped: false,
  reservationId: 'res-1',
  heldMicroUsd: 5,
  availableAfterMicroUsd: 0,
  reason: null,
};

const USAGE = { promptTokens: 1, completionTokens: 1, cachedPromptTokens: 0, reasoningTokens: 0 };

describe('toolCostMicroUsd', () => {
  it.each([
    [30_000, 30_000],
    [0.2, 1],
    [1.5, 2],
    [0, undefined],
    [-5, undefined],
    [Number.NaN, undefined],
    [undefined, undefined],
  ])('reserve: %s goes as %s, beside the tokens', async (given, wire) => {
    const stub = respondWith(200, { metered: false, reason: 'NOT_PAYG' });
    await meter().reserve({
      ...reserveInput,
      ...(given === undefined ? {} : { toolCostMicroUsd: given }),
    });
    expect(sentBody(stub)['toolCostMicroUsd']).toBe(wire);
    expect(sentBody(stub)['promptTokens']).toBe(10);
  });

  it('reserve: never beside a fixed price', async () => {
    const stub = respondWith(200, { metered: false, reason: 'NOT_PAYG' });
    await meter().reserve({ ...reserveInput, fixedCostMicroUsd: 0, toolCostMicroUsd: 9 });
    expect(sentBody(stub)).not.toHaveProperty('toolCostMicroUsd');
  });

  it.each([
    [{ toolCostMicroUsd: 1.1 }, 2],
    [{ toolCostMicroUsd: 5e9 }, PAYG_TOOL_COST_MICRO_USD_MAX],
    [{ toolCostMicroUsd: Number.POSITIVE_INFINITY }, PAYG_TOOL_COST_MICRO_USD_MAX],
    [{ toolCostMicroUsd: -1 }, undefined],
    [{ toolCostMicroUsd: Number.NaN }, undefined],
    [{ toolCostMicroUsd: 0 }, undefined],
    [{}, undefined],
    [{ toolCostMicroUsd: 7, fixedCostMicroUsd: 3 }, undefined],
  ])('finalize: %o goes as %s, at the top level', async (calls, wire) => {
    const stub = respondWith(200, { settled: true, billingMode: 'PAYG' });
    await meter().finalize(HOLD, USAGE, calls);
    expect(sentBody(stub)['toolCostMicroUsd']).toBe(wire);
    expect(sentBody(stub)['usage']).not.toHaveProperty('toolCostMicroUsd');
  });
});

const COST: PaygPlatformCostInput = {
  userId: 'u1',
  requestId: 'live:job-1:stt',
  provider: 'GEMINI',
  model: 'm',
  surface: PaygSurface.CHAT,
  costMicroUsd: 12.3,
  occurredAt: new Date('2026-12-20T10:00:00.000Z'),
};

describe('recordPlatformCost', () => {
  it('posts the contract body with the service token, the cost rounded up', async () => {
    const stub = respondWith(200, { recorded: true });
    await expect(meter().recordPlatformCost(COST)).resolves.toEqual({ status: 'RECORDED' });
    expect(stub.mock.calls[0]?.[0]).toBe(`${BASE}/platform-cost`);
    expect(stub.mock.calls[0]?.[1]).toMatchObject({ headers: { Authorization: 'Service tok' } });
    expect(sentBody(stub)).toEqual({
      ...COST,
      costMicroUsd: 13,
      occurredAt: '2026-12-20T10:00:00.000Z',
    });
  });

  const refused = (code: string): unknown => ({ status: 'REFUSED', code });
  const keep = (httpStatus: number): unknown => ({ status: 'KEEP', httpStatus });

  it.each([
    [200, { recorded: false }, { status: 'ALREADY_RECORDED' }],
    [200, {}, keep(200)],
    [409, { errorCode: 'PLATFORM_COST_CONFLICT' }, refused('PLATFORM_COST_CONFLICT')],
    [400, { errorCode: 'PLATFORM_COST_OUT_OF_PERIOD' }, refused('PLATFORM_COST_OUT_OF_PERIOD')],
    [400, { code: 'VALIDATION_FAILED' }, refused('VALIDATION_FAILED')],
    [404, { code: 'ENTITY_NOT_FOUND' }, refused('ENTITY_NOT_FOUND')],
    [404, { errorCode: 'ENTITY_NOT_FOUND' }, refused('ENTITY_NOT_FOUND')],
    [404, { message: 'Cannot POST' }, keep(404)],
    [404, undefined, keep(404)],
    [401, {}, keep(401)],
    [500, {}, keep(500)],
    [503, undefined, keep(503)],
  ])('%i %o', async (status, body, result) => {
    vi.useFakeTimers({ now: new Date('2026-12-20T10:00:00.000Z') });
    const stub = respondWith(status, body);
    await expect(meter().recordPlatformCost(COST)).resolves.toEqual(result);
    expect(stub).toHaveBeenCalledTimes(1);
  });

  it('keeps the cost when nothing answers', async () => {
    noAnswer();
    await expect(meter().recordPlatformCost(COST)).resolves.toEqual({
      status: 'KEEP',
      httpStatus: null,
    });
  });

  it('keeps a cost refused as out of period in the first minutes of its month only', async () => {
    respondWith(400, { errorCode: 'PLATFORM_COST_OUT_OF_PERIOD' });
    const occurredAt = new Date('2027-01-01T00:00:30.000Z');
    vi.useFakeTimers({ now: new Date('2027-01-01T00:01:00.000Z') });
    await expect(meter().recordPlatformCost({ ...COST, occurredAt })).resolves.toEqual(keep(400));
    // An old cost sent at the same moment is simply too old.
    await expect(meter().recordPlatformCost(COST)).resolves.toEqual(
      refused('PLATFORM_COST_OUT_OF_PERIOD'),
    );
    vi.setSystemTime(new Date('2027-01-01T00:06:00.000Z'));
    await expect(meter().recordPlatformCost({ ...COST, occurredAt })).resolves.toEqual(
      refused('PLATFORM_COST_OUT_OF_PERIOD'),
    );
  });

  it('refuses a date that is no date without calling', async () => {
    const stub = respondWith(200, { recorded: true });
    await expect(
      meter().recordPlatformCost({ ...COST, occurredAt: new Date('nope') }),
    ).resolves.toEqual(refused('VALIDATION_FAILED'));
    expect(stub).not.toHaveBeenCalled();
  });
});

describe('mayStart', () => {
  const no = (reason: string, code = BillingErrorCode.PAYG_PRICING_UNAVAILABLE): unknown => ({
    allowed: false,
    reason,
    code,
  });
  const ask = { userId: 'u1', provider: 'OPENAI', surface: PaygSurface.CHAT };

  it('204 allows, and sends only what was given', async () => {
    const stub = respondWith(204);
    await expect(meter().mayStart({ userId: 'u1' })).resolves.toEqual({ allowed: true });
    expect(stub.mock.calls[0]?.[0]).toBe(`${BASE}/may-start`);
    expect(sentBody(stub)).toEqual({ userId: 'u1' });
  });

  it('sends the expected cost rounded up', async () => {
    const stub = respondWith(204);
    await meter().mayStart({ ...ask, expectedCostMicroUsd: 2.5 });
    expect(sentBody(stub)).toEqual({ ...ask, expectedCostMicroUsd: 3 });
  });

  it.each([
    [
      402,
      { errorCode: 'PROVIDER_COST_BUDGET_EXCEEDED' },
      no('LIMIT_REACHED', BillingErrorCode.PROVIDER_COST_BUDGET_EXCEEDED),
    ],
    [402, undefined, no('LIMIT_REACHED', BillingErrorCode.PROVIDER_COST_BUDGET_EXCEEDED)],
    [400, { code: 'VALIDATION_FAILED' }, no('INVALID_REQUEST')],
    [404, { code: 'ENTITY_NOT_FOUND' }, no('UNKNOWN_USER')],
    // An auth-service without the route: the contract says do not start.
    [404, { message: 'Cannot POST' }, no('TRY_AGAIN')],
    [401, {}, no('TRY_AGAIN')],
    [500, undefined, no('TRY_AGAIN')],
  ])('%i %o', async (status, body, result) => {
    respondWith(status, body);
    await expect(meter().mayStart(ask)).resolves.toEqual(result);
  });

  // The contract says 204: any other success is not auth's route answering (a proxy page, a wrong address).
  it.each([
    [200, undefined],
    [200, { ok: true }],
    [201, {}],
    [202, undefined],
  ])('does not start on %i %o', async (status, body) => {
    respondWith(status, body);
    await expect(meter().mayStart(ask)).resolves.toEqual(no('TRY_AGAIN'));
  });

  it('says try again when nothing answers', async () => {
    noAnswer();
    await expect(meter().mayStart(ask)).resolves.toEqual(no('TRY_AGAIN'));
  });

  it.each(['LOCAL', 'LLAMACPP'])(
    '%s passes without a call, even with auth away',
    async (provider) => {
      const stub = noAnswer();
      await expect(meter().mayStart({ userId: 'u1', provider })).resolves.toEqual({
        allowed: true,
      });
      expect(stub).not.toHaveBeenCalled();
    },
  );
});
