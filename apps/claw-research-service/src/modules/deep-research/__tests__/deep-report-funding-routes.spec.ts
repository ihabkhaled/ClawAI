import { type INestApplication, Module } from '@nestjs/common';
import { APP_FILTER, Reflector } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { DeepResearchReportCallOutcome } from '@claw/shared-types';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { GlobalExceptionFilter } from '../../../app/filters/global-exception.filter';
import { ServiceTokenGuard } from '../../../app/guards/service-token.guard';
import { DeepResearchEvidenceController } from '../controllers/deep-research-evidence.controller';
import { DeepJobHandoverManager } from '../managers/deep-job-handover.manager';
import { DeepJobEvidenceService } from '../services/deep-job-evidence.service';
import { DeepJobReportWritebackService } from '../services/deep-job-report-writeback.service';
import { DeepReportFundingService } from '../services/deep-report-funding.service';

vi.mock('../../../app/config/app.config', () => ({
  AppConfig: { get: () => ({ INTER_SERVICE_AUTH_TOKEN: 't'.repeat(32) }) },
}));

const funding = {
  terms: vi.fn(async () => ({ waiting: true })),
  open: vi.fn(async () => ({ granted: false })),
  close: vi.fn(async () => ({ booked: true })),
};

@Module({
  controllers: [DeepResearchEvidenceController],
  providers: [
    Reflector,
    ServiceTokenGuard,
    { provide: DeepReportFundingService, useValue: funding },
    { provide: DeepJobEvidenceService, useValue: {} },
    { provide: DeepJobReportWritebackService, useValue: {} },
    { provide: DeepJobHandoverManager, useValue: {} },
    { provide: APP_FILTER, useClass: GlobalExceptionFilter },
  ],
})
class FundingTestModule {}

const TOKEN = `Service ${'t'.repeat(32)}`;
const call = {
  userId: 'u1',
  operationId: 'op-1',
  provider: 'GEMINI',
  model: 'm',
  promptTokens: 900,
  maxOutputTokens: 2000,
  minOutputTokens: 400,
};
const usage = {
  inputTokens: 40,
  cachedInputTokens: 60,
  cacheWriteInputTokens: 0,
  outputTokens: 50,
};
const result = {
  userId: 'u1',
  grantId: 'g1',
  outcome: DeepResearchReportCallOutcome.ANSWERED,
  usage,
};
const ROUTES = [
  ['report-funding', { userId: 'u1', models: [{ provider: 'GEMINI', model: 'm' }] }, funding.terms],
  ['report-calls', call, funding.open],
  ['report-calls/result', result, funding.close],
] as const;

describe('the routes a report is paid through (M2-3)', () => {
  let app: INestApplication;
  let base = '';

  beforeAll(async () => {
    const built = await Test.createTestingModule({ imports: [FundingTestModule] }).compile();
    app = built.createNestApplication();
    await app.listen(0, '127.0.0.1');
    base = await app.getUrl();
  });
  afterAll(() => app.close());
  beforeEach(() => vi.clearAllMocks());

  const post = async (path: string, body: unknown, authorization = ''): Promise<number> =>
    (
      await fetch(`${base}/internal/research/deep/jobs/job-1/${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization },
        body: JSON.stringify(body),
      })
    ).status;

  it.each(ROUTES)('takes exactly this body from chat-service on %s', async (path, body, spy) => {
    expect(await post(path, body, TOKEN)).toBe(200);
    expect(spy).toHaveBeenCalledWith('job-1', body);
  });

  it.each(ROUTES)('refuses a browser or a wrong token on %s', async (path, body, spy) => {
    for (const authorization of ['', 'Bearer a.user.token', `Service ${'x'.repeat(32)}`]) {
      expect(await post(path, body, authorization)).toBe(401);
    }
    expect(spy).not.toHaveBeenCalled();
  });

  it.each(ROUTES)('refuses an amount or any other extra field on %s', async (path, body, spy) => {
    expect(await post(path, { ...body, costMicroUsd: 1 }, TOKEN)).toBe(400);
    expect(spy).not.toHaveBeenCalled();
  });

  it('refuses an answered call that does not name its tokens', async () => {
    const { usage: _usage, ...bare } = result;
    expect(await post('report-calls/result', bare, TOKEN)).toBe(400);
    const unusable = { ...bare, outcome: DeepResearchReportCallOutcome.UNUSABLE };
    expect(await post('report-calls/result', unusable, TOKEN)).toBe(200);
  });
});
