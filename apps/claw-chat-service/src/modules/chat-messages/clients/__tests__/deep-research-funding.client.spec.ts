import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { DeepResearchReportCallOutcome, DeepResearchReportCallRefusal } from '@claw/shared-types';
import { resetInternalHostAllowlist } from '@claw/shared-utilities';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { DeepResearchFundingClient } from '../deep-research-funding.client';

const world = vi.hoisted(() => ({ baseUrl: '' }));
vi.mock('../../../../app/config/app.config', () => ({
  AppConfig: { get: () => ({ RESEARCH_SERVICE_URL: world.baseUrl }) },
}));
vi.mock('../../../../common/utilities', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  buildInterServiceAuthHeader: () => 'Bearer test-token',
}));

const seen: Array<{ line: string; auth: string | undefined; body: unknown }> = [];
let answer: { status: number; body: unknown } = { status: 200, body: {} };
let server: Server;

beforeAll(async () => {
  server = createServer((req, res) => {
    let raw = '';
    req.on('data', (chunk: Buffer) => {
      raw += chunk.toString('utf8');
    });
    req.on('end', () => {
      seen.push({
        line: `${req.method ?? ''} ${req.url ?? ''}`,
        auth: req.headers.authorization,
        body: JSON.parse(raw),
      });
      res.writeHead(answer.status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(answer.body));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  world.baseUrl = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;
  vi.stubEnv('RESEARCH_SERVICE_URL', world.baseUrl);
  resetInternalHostAllowlist();
});
afterAll(async () => {
  vi.unstubAllEnvs();
  resetInternalHostAllowlist();
  await new Promise<void>((resolve) => server.close(() => resolve()));
});
beforeEach(() => {
  seen.length = 0;
});

const PATH = '/api/v1/internal/research/deep/jobs/job-1';
const client = new DeepResearchFundingClient();
const terms = { userId: 'u1', models: [{ provider: 'GEMINI', model: 'm' }] };
const call = {
  userId: 'u1',
  operationId: 'op-1',
  provider: 'GEMINI',
  model: 'm',
  promptTokens: 900,
  maxOutputTokens: 2000,
  minOutputTokens: 400,
};
const grant = {
  grantId: 'g1',
  jobId: 'job-1',
  operationId: 'op-1',
  provider: 'GEMINI',
  model: 'm',
  maxOutputTokens: 2000,
  expiresAt: '2030-01-01T00:00:00.000Z',
};
const result = {
  userId: 'u1',
  grantId: 'g1',
  outcome: DeepResearchReportCallOutcome.ANSWERED,
  usage: { inputTokens: 40, cachedInputTokens: 60, cacheWriteInputTokens: 0, outputTokens: 50 },
};

describe('asking research-service to pay for a report (M2-3)', () => {
  it('sends exactly these three bodies, with the service token', async () => {
    answer = { status: 200, body: { waiting: true, reserveMicroUsd: 5, models: [] } };
    await expect(client.terms('job-1', terms, 2000)).resolves.toEqual(answer.body);
    answer = { status: 200, body: { granted: true, grant } };
    await expect(client.open('job-1', call, 2000)).resolves.toEqual({ granted: true, grant });
    answer = { status: 200, body: { booked: true } };
    await expect(client.close('job-1', result, 2000)).resolves.toBe(true);

    const auth = 'Bearer test-token';
    expect(seen).toEqual([
      { line: `POST ${PATH}/report-funding`, auth, body: terms },
      { line: `POST ${PATH}/report-calls`, auth, body: call },
      { line: `POST ${PATH}/report-calls/result`, auth, body: result },
    ]);
  });

  it('reads a job that is gone or not this person’s as no money, not as an error', async () => {
    answer = { status: 404, body: {} };
    await expect(client.terms('job-1', terms, 2000)).resolves.toBeNull();
    await expect(client.open('job-1', call, 2000)).resolves.toEqual({
      granted: false,
      refusal: DeepResearchReportCallRefusal.NOT_WAITING,
    });
    await expect(client.close('job-1', result, 2000)).resolves.toBe(false);
  });

  it('throws on any answer that is not a clear one, so no call is made on it', async () => {
    for (const odd of [
      { status: 200, body: {} },
      { status: 200, body: { granted: true } },
      { status: 200, body: { granted: true, grant: { ...grant, maxOutputTokens: 0 } } },
      { status: 401, body: {} },
      { status: 503, body: {} },
    ]) {
      answer = odd;
      await expect(client.open('job-1', call, 2000)).rejects.toThrow();
      await expect(client.terms('job-1', terms, 2000)).rejects.toThrow();
    }
  });

  it('gives a booking up only when repeating it cannot help', async () => {
    for (const status of [400, 404, 422]) {
      answer = { status, body: {} };
      await expect(client.close('job-1', result, 2000)).resolves.toBe(false);
    }
    for (const status of [401, 403, 408, 429, 500, 503]) {
      answer = { status, body: {} };
      await expect(client.close('job-1', result, 2000)).rejects.toThrow(String(status));
    }
  });
});
