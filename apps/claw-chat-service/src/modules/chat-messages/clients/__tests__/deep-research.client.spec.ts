import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { DEEP_RESEARCH_LANGUAGES, DEEP_RESEARCH_REPORT_CHARS_CEILING } from '@claw/shared-types';
import { resetInternalHostAllowlist } from '@claw/shared-utilities';
import { afterAll, beforeAll, vi } from 'vitest';

import { DeepResearchClient } from '../deep-research.client';
import { DeepResearchStartKind } from '../../enums/deep-research-start-kind.enum';

type Seen = {
  method: string;
  url: string;
  headers: IncomingMessage['headers'];
  body: Record<string, unknown>;
};

const world = vi.hoisted(() => ({ baseUrl: '' }));

vi.mock('../../../../app/config/app.config', () => ({
  AppConfig: { get: () => ({ RESEARCH_SERVICE_URL: world.baseUrl }) },
}));
vi.mock('../../../../common/utilities', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  buildInterServiceAuthHeader: () => 'Bearer test-token',
}));

/**
 * A small research-service built from CONTRACTS.md section 4: start (202 with the job view), the consent and no-credit
 * refusals, evidence, write-back and cancel. The client talks to it over real HTTP.
 */
const seen: Seen[] = [];
let respond: (request: Seen) => { status: number; body: unknown } = () => ({
  status: 404,
  body: {},
});
let server: Server;

beforeAll(async () => {
  server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => chunks.push(chunk));
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      const request: Seen = {
        method: req.method ?? '',
        url: req.url ?? '',
        headers: req.headers,
        body: raw.length === 0 ? {} : (JSON.parse(raw) as Record<string, unknown>),
      };
      seen.push(request);
      const answer = respond(request);
      res.writeHead(answer.status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(answer.body));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  world.baseUrl = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;
  // Declared the way a deployment declares it. The host guard stands down only when no `*_API_URL`-style variable is
  // set, and GitHub's runners set GITHUB_API_URL: without this the spec passes locally and fails there.
  vi.stubEnv('RESEARCH_SERVICE_URL', world.baseUrl);
  resetInternalHostAllowlist();
});
afterAll(async () => {
  vi.unstubAllEnvs();
  resetInternalHostAllowlist();
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

const startBody = {
  userId: 'user-1',
  threadId: 'thread-1',
  userMessageId: 'um-1',
  assistantMessageId: 'am-1',
  topic: 'Topic',
  model: { provider: 'GEMINI', model: 'm' },
  confirmedPaid: false,
};

describe('DeepResearchClient against a small research-service', () => {
  const client = new DeepResearchClient();
  beforeEach(() => {
    seen.length = 0;
  });

  it('starts a job: 202 with the job view, keyed by chat:<userMessageId>', async () => {
    respond = () => ({ status: 202, body: { id: 'job-1', status: 'QUEUED' } });

    await expect(client.startJob(startBody, 3000)).resolves.toEqual({
      kind: DeepResearchStartKind.STARTED,
      jobId: 'job-1',
    });

    const request = seen[0]!;
    expect(request.method).toBe('POST');
    expect(request.url).toBe('/api/v1/internal/research/deep/jobs');
    expect(request.headers['idempotency-key']).toBe('chat:um-1');
    expect(request.headers['authorization']).toBe('Bearer test-token');
  });

  it('sends exactly the fields of the contract: research-service refuses any other (strict body)', async () => {
    // CONTRACTS.md section 4, POST internal/research/deep/jobs. The research schema is strict on these.
    const CONTRACT_FIELDS = [
      'userId',
      'threadId',
      'userMessageId',
      'assistantMessageId',
      'topic',
      'contextSummary',
      'language',
      'model',
      'confirmedPaid',
      'confirmedPriceMicroUsd',
    ];
    respond = (request) => {
      const extra = Object.keys(request.body).filter((key) => !CONTRACT_FIELDS.includes(key));
      return extra.length > 0
        ? { status: 400, body: { code: 'VALIDATION_ERROR', extra } }
        : { status: 202, body: { id: 'job-1' } };
    };

    await expect(
      client.startJob(
        {
          ...startBody,
          contextSummary: 'earlier turns',
          language: 'en',
          confirmedPaid: true,
          confirmedPriceMicroUsd: 1_000_000,
        },
        3000,
      ),
    ).resolves.toEqual({ kind: DeepResearchStartKind.STARTED, jobId: 'job-1' });
  });

  it('sends the agreed price with the confirmation', async () => {
    respond = () => ({ status: 202, body: { id: 'job-1' } });
    await client.startJob(
      { ...startBody, confirmedPaid: true, confirmedPriceMicroUsd: 1_000_000 },
      3000,
    );
    expect(seen[0]?.body['confirmedPriceMicroUsd']).toBe(1_000_000);
  });

  it('reads a consent refusal with its price', async () => {
    respond = () => ({
      status: 409,
      body: { code: 'DEEP_RESEARCH_CONSENT_REQUIRED', details: { priceMicroUsd: 5 } },
    });
    await expect(client.startJob(startBody, 3000)).resolves.toEqual({
      kind: DeepResearchStartKind.CONSENT,
      priceMicroUsd: 5,
    });
  });

  it('sends a bought budget with the start and reads the budget range of a consent refusal (ADR-311)', async () => {
    respond = () => ({ status: 202, body: { id: 'job-1' } });
    await client.startJob(
      {
        ...startBody,
        confirmedPaid: true,
        confirmedPriceMicroUsd: 5_000_000,
        budgetMicroUsd: 5_000_000,
      },
      3000,
    );
    expect(seen[0]?.body['budgetMicroUsd']).toBe(5_000_000);

    const budget = {
      minMicroUsd: 1_000_000,
      maxMicroUsd: 20_000_000,
      defaultMicroUsd: 2_000_000,
    };
    respond = () => ({
      status: 409,
      body: {
        code: 'DEEP_RESEARCH_CONSENT_REQUIRED',
        details: { priceMicroUsd: 1_000_000, budget: { ...budget, marginBps: 1060 } },
      },
    });
    await expect(client.startJob(startBody, 3000)).resolves.toStrictEqual({
      kind: DeepResearchStartKind.CONSENT,
      priceMicroUsd: 1_000_000,
      budget,
    });
  });

  it('keeps the budget range of a refusal that carries no marginBps', async () => {
    const budget = { minMicroUsd: 1_000_000, maxMicroUsd: 20_000_000, defaultMicroUsd: 2_000_000 };
    respond = () => ({
      status: 409,
      body: {
        code: 'DEEP_RESEARCH_CONSENT_REQUIRED',
        details: { priceMicroUsd: 1_000_000, budget },
      },
    });

    await expect(client.startJob(startBody, 3000)).resolves.toStrictEqual({
      kind: DeepResearchStartKind.CONSENT,
      priceMicroUsd: 1_000_000,
      budget,
    });
  });

  it('drops a budget range with an unknown shape instead of passing it to the page', async () => {
    respond = () => ({
      status: 409,
      body: {
        code: 'DEEP_RESEARCH_CONSENT_REQUIRED',
        details: { priceMicroUsd: 1_000_000, budget: { minMicroUsd: 'x', evil: true } },
      },
    });

    await expect(client.startJob(startBody, 3000)).resolves.toEqual({
      kind: DeepResearchStartKind.CONSENT,
      priceMicroUsd: 1_000_000,
    });
  });

  it('reads a no-credit refusal as a result, not an error', async () => {
    respond = () => ({ status: 402, body: { code: 'DEEP_RESEARCH_NO_CREDIT_OR_LIMIT' } });
    await expect(client.startJob(startBody, 3000)).resolves.toEqual({
      kind: DeepResearchStartKind.REFUSED,
      code: 'DEEP_RESEARCH_NO_CREDIT_OR_LIMIT',
      status: 402,
    });
  });

  it('throws on a 5xx and on a started answer without an id', async () => {
    respond = () => ({ status: 503, body: {} });
    await expect(client.startJob(startBody, 3000)).rejects.toThrow('503');
    respond = () => ({ status: 202, body: {} });
    await expect(client.startJob(startBody, 3000)).rejects.toThrow('without an id');
  });

  it('reads the evidence of a job that searched every supported language', async () => {
    const languages = DEEP_RESEARCH_LANGUAGES.map((language) => language);
    expect(languages.length).toBeGreaterThan(40);
    respond = () => ({
      status: 200,
      body: { jobId: 'job-1', topic: 'T', sources: [], coverage: { searches: 60, languages } },
    });

    const evidence = await client.readEvidence('job-1', 'user-1', 3000);

    expect(evidence?.coverage.languages).toEqual(languages);
  });

  it('parses evidence, caps hostile sizes and tolerates unknown enum values', async () => {
    respond = () => ({
      status: 200,
      body: {
        jobId: 'job-1',
        topic: 'T',
        subQuestions: Array.from({ length: 500 }, (_v, i) => `q${String(i)}`),
        sources: [
          {
            index: 1,
            url: 'https://a.test',
            host: 'a.test',
            note: 'n'.repeat(100_000),
            sourceType: 'WHO_KNOWS',
            readRoute: 'NOPE',
          },
        ],
        coverage: { searches: 1 },
      },
    });

    const evidence = await client.readEvidence('job-1', 'user-1', 3000);

    expect(evidence?.subQuestions.length).toBeLessThan(500);
    expect((evidence?.sources[0]?.note ?? '').length).toBeLessThan(100_000);
    expect(evidence?.sources[0]?.sourceType).toBe('OTHER');
    expect(seen[0]?.url).toBe('/api/v1/internal/research/deep/jobs/job-1/evidence?userId=user-1');
  });

  it.each([
    ['Latin', 'a'],
    ['Thai, three bytes a character', '\u0E01'],
  ])(
    'reads back the longest report research-service may keep, whole (%s)',
    async (_name, letter) => {
      const reportMarkdown = letter.repeat(DEEP_RESEARCH_REPORT_CHARS_CEILING);
      respond = () => ({
        status: 200,
        body: { jobId: 'job-1', topic: 'T', sources: [], coverage: {}, reportMarkdown },
      });

      const evidence = await client.readEvidence('job-1', 'user-1', 15_000);

      expect(evidence?.reportMarkdown?.length).toBe(DEEP_RESEARCH_REPORT_CHARS_CEILING);
      expect(evidence?.reportMarkdown === reportMarkdown).toBe(true);
    },
  );

  it('returns null for another user job (404) and for evidence that fails its schema', async () => {
    respond = () => ({ status: 404, body: {} });
    await expect(client.readEvidence('job-1', 'intruder', 3000)).resolves.toBeNull();
    respond = () => ({ status: 200, body: { sources: 'nope' } });
    await expect(client.readEvidence('job-1', 'user-1', 3000)).resolves.toBeNull();
  });

  it('encodes a hostile job id so it cannot climb out of the route', async () => {
    respond = () => ({ status: 404, body: {} });
    await client.readEvidence('../../admin', 'u', 3000);
    expect(seen[0]?.url).toContain('..%2F..%2Fadmin');
  });

  it('writes back with the outcome field, returns false on a 4xx and throws on a 5xx', async () => {
    const result = {
      outcome: 'WRITTEN',
      markdown: 'm',
      provider: 'p',
      model: 'x',
      wordCount: 1,
      partial: false,
    } as never;
    respond = () => ({ status: 200, body: {} });
    await expect(client.writeBack('j', 'u', result, 3000)).resolves.toBe(true);
    expect(seen[0]?.url).toBe('/api/v1/internal/research/deep/jobs/j/report');
    expect(seen[0]?.body).toMatchObject({ userId: 'u', outcome: 'WRITTEN', partial: false });
    respond = () => ({ status: 409, body: {} });
    await expect(client.writeBack('j', 'u', result, 3000)).resolves.toBe(false);
    respond = () => ({ status: 502, body: {} });
    await expect(client.writeBack('j', 'u', result, 3000)).rejects.toThrow('502');
  });

  it('cancels a job and never throws when research-service is unreachable', async () => {
    respond = () => ({ status: 200, body: {} });
    await expect(client.cancelJob('job-1', 'user-1', 3000)).resolves.toBe(true);
    expect(seen[0]?.url).toBe('/api/v1/internal/research/deep/jobs/job-1/cancel');
    expect(seen[0]?.body).toEqual({ userId: 'user-1' });

    respond = () => ({ status: 500, body: {} });
    await expect(client.cancelJob('job-1', 'user-1', 3000)).resolves.toBe(false);
  });
});
