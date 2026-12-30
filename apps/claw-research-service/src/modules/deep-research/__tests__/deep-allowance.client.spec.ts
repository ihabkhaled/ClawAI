import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

import { DeepResearchSettlement } from '@claw/shared-types';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { DeepAllowanceClient } from '../clients/deep-allowance.client';
import { DeepAllowanceUnknownRequestError } from '../errors/deep-allowance-unknown-request.error';
import { DeepAllowanceRequestReleasedError } from '../errors/deep-allowance-request-released.error';
import { DeepAllowanceUnavailableError } from '../errors/deep-allowance-unavailable.error';

const config = { AUTH_SERVICE_URL: '', INTER_SERVICE_AUTH_TOKEN: 's'.repeat(32) };

vi.mock('../../../app/config/app.config', () => ({ AppConfig: { get: () => config } }));

const admitted = {
  outcome: 'INCLUDED',
  reason: null,
  size: 'STANDARD',
  priceMicroUsd: 1_000_000,
  limit: 5,
  used: 1,
  remaining: 4,
  creditAvailableMicroUsd: 0,
};

type Seen = { method: string; url: string; authorization: string | undefined; body: unknown };

const UNKNOWN_REQUEST = {
  statusCode: 404,
  code: 'DEEP_RESEARCH_REQUEST_UNKNOWN',
  message: 'request id is unknown',
};

describe('the typed client of auth-service allowance (against a local fake)', () => {
  let server: Server;
  const seen: Seen[] = [];
  let reply: { status: number; body: unknown } = { status: 200, body: admitted };
  const client = new DeepAllowanceClient();

  beforeAll(async () => {
    server = createServer((request: IncomingMessage, response) => {
      const chunks: Buffer[] = [];
      request.on('data', (chunk: Buffer) => chunks.push(chunk));
      request.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        seen.push({
          method: request.method ?? '',
          url: request.url ?? '',
          authorization: request.headers.authorization,
          body: text === '' ? undefined : JSON.parse(text),
        });
        response.writeHead(reply.status, { 'content-type': 'application/json' });
        response.end(JSON.stringify(reply.body));
      });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    config.AUTH_SERVICE_URL = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;
  });

  afterAll(async () => {
    await new Promise((resolve) => server.close(resolve));
  });

  beforeEach(() => {
    seen.length = 0;
    reply = { status: 200, body: admitted };
  });

  it('posts the admission with the service token and reads a typed answer', async () => {
    const result = await client.admit({ userId: 'u1', requestId: 'chat:m1', confirmedPaid: false });

    expect(result).toMatchObject({ outcome: 'INCLUDED', size: 'STANDARD', remaining: 4 });
    expect(seen[0]).toEqual({
      method: 'POST',
      url: '/api/v1/internal/deep-research/admit',
      authorization: `Service ${'s'.repeat(32)}`,
      body: { userId: 'u1', requestId: 'chat:m1', confirmedPaid: false },
    });
  });

  it.each([
    ['with marginBps', { marginBps: 2500 }],
    ['without marginBps', {}],
  ])(
    'reads admit, its refusal and the snapshot %s, keeping the budget range and dropping the margin',
    async (_name, extra) => {
      const budget = {
        minMicroUsd: 1_000_000,
        maxMicroUsd: 20_000_000,
        defaultMicroUsd: 2_000_000,
      };
      const sent = { ...budget, ...extra };
      const request = { userId: 'u1', requestId: 'chat:m1', confirmedPaid: true };
      reply = { status: 200, body: { ...admitted, maxCostMicroUsd: 700_000, budget: sent } };
      await expect(client.admit(request)).resolves.toMatchObject({
        outcome: 'INCLUDED',
        maxCostMicroUsd: 700_000,
        budget,
      });
      reply = {
        status: 200,
        body: { ...admitted, outcome: 'REFUSED', reason: 'NO_CREDIT_OR_LIMIT', budget: sent },
      };
      await expect(client.admit(request)).resolves.toMatchObject({ outcome: 'REFUSED', budget });
      reply = { status: 200, body: { ...admitted, exempt: false, blockedBy: null, budget: sent } };
      const snapshot = await client.allowance('u1');
      expect(snapshot.budget).toStrictEqual(budget);
    },
  );

  it('posts a settlement and reads the snapshot by user', async () => {
    await client.settle({
      userId: 'u1',
      requestId: 'k',
      settlement: DeepResearchSettlement.RELEASE,
    });
    reply = {
      status: 200,
      body: { ...admitted, exempt: false, blockedBy: null },
    };
    await expect(client.allowance('u/1')).resolves.toMatchObject({ used: 1, exempt: false });

    expect(seen[0]?.url).toBe('/api/v1/internal/deep-research/settle');
    expect(seen[0]?.body).toEqual({ userId: 'u1', requestId: 'k', settlement: 'RELEASE' });
    expect(seen[1]).toMatchObject({
      method: 'GET',
      url: '/api/v1/internal/deep-research/allowance/u%2F1',
    });
  });

  it('reads the released-id 409 of admit by its code, and any other 409 as no answer', async () => {
    reply = { status: 409, body: { code: 'DEEP_RESEARCH_REQUEST_RELEASED', message: 'released' } };
    await expect(
      client.admit({ userId: 'u1', requestId: 'k', confirmedPaid: false }),
    ).rejects.toBeInstanceOf(DeepAllowanceRequestReleasedError);
    reply = { status: 409, body: { message: 'busy' } };
    await expect(
      client.admit({ userId: 'u1', requestId: 'k', confirmedPaid: false }),
    ).rejects.toBeInstanceOf(DeepAllowanceUnavailableError);
  });

  it.each([500, 502, 503, 401, 403])(
    'treats status %i as no answer, never as a yes',
    async (status) => {
      reply = { status, body: { message: 'no' } };
      await expect(
        client.admit({ userId: 'u1', requestId: 'k', confirmedPaid: false }),
      ).rejects.toBeInstanceOf(DeepAllowanceUnavailableError);
      await expect(
        client.settle({ userId: 'u1', requestId: 'k', settlement: DeepResearchSettlement.CONSUME }),
      ).rejects.toBeInstanceOf(DeepAllowanceUnavailableError);
    },
  );

  it('counts a RELEASE of an unknown request id as done: nothing was held', async () => {
    reply = { status: 200, body: { applied: false, state: null, billing: null } };
    await expect(
      client.settle({ userId: 'u1', requestId: 'k', settlement: DeepResearchSettlement.RELEASE }),
    ).resolves.toBeUndefined();
    reply = { status: 404, body: UNKNOWN_REQUEST };
    await expect(
      client.settle({ userId: 'u1', requestId: 'k', settlement: DeepResearchSettlement.RELEASE }),
    ).resolves.toBeUndefined();
  });

  it('does not read a missing route (any other 404) as an unknown request: the settlement stays owed', async () => {
    reply = {
      status: 404,
      body: {
        statusCode: 404,
        message: 'Cannot POST /api/v1/internal/deep-research/settle',
        error: 'Not Found',
      },
    };
    for (const settlement of [DeepResearchSettlement.RELEASE, DeepResearchSettlement.CONSUME]) {
      const error = await client
        .settle({ userId: 'u1', requestId: 'k', settlement })
        .catch((caught: unknown) => caught);
      expect(error).toBeInstanceOf(DeepAllowanceUnavailableError);
      expect((error as DeepAllowanceUnavailableError).outage).toBe(true);
    }
    reply = {
      status: 404,
      body: { code: 'ENTITY_NOT_FOUND', message: "User with id 'u1' not found" },
    };
    await expect(
      client.settle({ userId: 'u1', requestId: 'k', settlement: DeepResearchSettlement.RELEASE }),
    ).rejects.toBeInstanceOf(DeepAllowanceUnavailableError);
  });

  it('tells an outage (502, 503, 504) from a refusal of one job (400, 409, 422, 500)', async () => {
    for (const [status, outage] of [
      [502, true],
      [503, true],
      [504, true],
      [400, false],
      [409, false],
      [422, false],
      [500, false],
    ] as const) {
      reply = { status, body: { message: 'no' } };
      const error = await client
        .settle({ userId: 'u1', requestId: 'k', settlement: DeepResearchSettlement.RELEASE })
        .catch((caught: unknown) => caught);
      expect((error as DeepAllowanceUnavailableError).outage, String(status)).toBe(outage);
    }
  });

  it('keeps a RELEASE owed while auth-service says the refund is still pending', async () => {
    reply = {
      status: 200,
      body: {
        applied: true,
        state: 'RELEASED',
        billing: 'PAID',
        refundedMicroUsd: 0,
        refundPending: true,
      },
    };
    await expect(
      client.settle({ userId: 'u1', requestId: 'k', settlement: DeepResearchSettlement.RELEASE }),
    ).rejects.toBeInstanceOf(DeepAllowanceUnavailableError);
    reply = { status: 200, body: { applied: false, refundedMicroUsd: 5, refundPending: false } };
    await expect(
      client.settle({ userId: 'u1', requestId: 'k', settlement: DeepResearchSettlement.RELEASE }),
    ).resolves.toBeUndefined();
  });

  it('answers a RELEASE of a young pending claim (409) as no answer, to be sent again later', async () => {
    reply = { status: 409, body: { message: 'too young' } };
    await expect(
      client.settle({ userId: 'u1', requestId: 'k', settlement: DeepResearchSettlement.RELEASE }),
    ).rejects.toBeInstanceOf(DeepAllowanceUnavailableError);
  });

  it('raises a CONSUME of an unknown request id (404) as its own error, never as done or as an outage', async () => {
    reply = { status: 404, body: UNKNOWN_REQUEST };
    const error = await client
      .settle({ userId: 'u1', requestId: 'k', settlement: DeepResearchSettlement.CONSUME })
      .catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(DeepAllowanceUnknownRequestError);
    expect((error as DeepAllowanceUnknownRequestError).requestId).toBe('k');
  });

  it('refuses an answer it cannot read', async () => {
    for (const body of [
      {},
      { ...admitted, outcome: 'MAYBE' },
      { ...admitted, used: -1 },
      'yes',
      null,
    ]) {
      reply = { status: 200, body };
      await expect(
        client.admit({ userId: 'u1', requestId: 'k', confirmedPaid: false }),
      ).rejects.toBeInstanceOf(DeepAllowanceUnavailableError);
    }
  });

  it('treats a dead host as no answer', async () => {
    const saved = config.AUTH_SERVICE_URL;
    config.AUTH_SERVICE_URL = 'http://127.0.0.1:1';
    try {
      await expect(
        client.admit({ userId: 'u1', requestId: 'k', confirmedPaid: false }),
      ).rejects.toBeInstanceOf(DeepAllowanceUnavailableError);
    } finally {
      config.AUTH_SERVICE_URL = saved;
    }
  });

  describe('more budget for a paused job', () => {
    const ask = {
      userId: 'user-1',
      requestId: 'page:1',
      pauseId: 'pause-1',
      approvalKey: 'pause-1',
      addMicroUsd: 400,
      expectedTotalMicroUsd: 1_400,
    };

    it('is asked for as it was approved, and a decision is an answer either way', async () => {
      const yes = { applied: true, totalBudgetMicroUsd: 1_400, maxCostMicroUsd: 700 };
      reply = { status: 200, body: { ...yes, grossMarginBps: 1 } };
      await expect(client.extend(ask)).resolves.toEqual(yes);
      expect(seen.at(-1)).toMatchObject({
        method: 'POST',
        url: '/api/v1/internal/deep-research/extend',
        body: ask,
      });
      const no = { applied: false, refusal: 'NO_CREDIT' };
      reply = { status: 200, body: no };
      await expect(client.extend(ask)).resolves.toEqual(no);
    });

    it.each([
      [500, {}],
      [503, { code: 'X' }],
      [404, {}],
      [200, { applied: true }],
      [200, { applied: false, refusal: 'SOMETHING_NEW' }],
    ])('is unknown, never a no, on %i %j', async (status, body) => {
      reply = { status, body };
      await expect(client.extend(ask)).rejects.toBeInstanceOf(DeepAllowanceUnavailableError);
    });
  });

  describe('the money of a job', () => {
    const line = {
      key: 'BASE',
      priceMicroUsd: 5_000_000,
      usedMicroUsd: 1_000_000,
      plannedUnits: 0,
      doneUnits: 3,
      chargedInFull: false,
    };
    const money = {
      limitMicroUsd: 5_000_000,
      usedMicroUsd: 1_000_000,
      heldMicroUsd: 0,
      leftMicroUsd: 4_000_000,
      lines: [line],
      final: null,
    };
    const ask = {
      userId: 'user-1',
      requestId: 'page:1',
      pricePolicyVersion: 2,
      heldCostMicroUsd: 0,
      lines: [],
    };

    it('is asked for with the facts and read without anything internal', async () => {
      reply = {
        status: 200,
        body: {
          money: { ...money, grossMarginBps: 1, lines: [{ ...line, usedCostMicroUsd: 1 }] },
        },
      };

      await expect(client.money(ask)).resolves.toEqual(money);

      expect(seen.at(-1)).toMatchObject({
        method: 'POST',
        url: '/api/v1/internal/deep-research/money',
        body: ask,
      });
    });

    it('may be unknown, and is refused when unreadable', async () => {
      reply = { status: 200, body: { money: null } };
      await expect(client.money(ask)).resolves.toBeNull();
      reply = { status: 200, body: { money: { ...money, leftMicroUsd: -1 } } };
      await expect(client.money(ask)).rejects.toBeInstanceOf(DeepAllowanceUnavailableError);
    });
  });
});
