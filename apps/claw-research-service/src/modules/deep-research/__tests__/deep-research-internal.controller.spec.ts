import {
  type CanActivate,
  type INestApplication,
  Module,
  UnauthorizedException,
} from '@nestjs/common';
import { APP_FILTER, Reflector } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { ServiceTokenGuard } from '../../../app/guards/service-token.guard';
import { GlobalExceptionFilter } from '../../../app/filters/global-exception.filter';
import { DeepResearchInternalController } from '../controllers/deep-research-internal.controller';
import { internalStartDeepJobSchema } from '../dto/deep-job.dto';
import { chatStartRequestOf } from '../utilities/deep-job-start-request.utility';
import { DeepResearchAdmissionService } from '../services/deep-research-admission.service';
import { DeepResearchJobsService } from '../services/deep-research-jobs.service';

vi.mock('../../../app/config/app.config', () => ({
  AppConfig: { get: () => ({ INTER_SERVICE_AUTH_TOKEN: 't'.repeat(32) }) },
}));

const admission = { start: vi.fn() };
const jobs = { cancel: vi.fn() };

@Module({
  controllers: [DeepResearchInternalController],
  providers: [
    Reflector,
    ServiceTokenGuard,
    { provide: DeepResearchAdmissionService, useValue: admission },
    { provide: DeepResearchJobsService, useValue: jobs },
    { provide: APP_FILTER, useClass: GlobalExceptionFilter },
  ],
})
class InternalTestModule {}

const body = {
  userId: 'user-1',
  threadId: 'thread-1',
  userMessageId: 'msg-1',
  assistantMessageId: 'msg-2',
  topic: 'solar panel recycling',
  model: { provider: 'gemini', model: 'gemini-pro' },
  confirmedPaid: false,
};

describe('internal start for chat-service', () => {
  let app: INestApplication;
  let base = '';

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [InternalTestModule] }).compile();
    app = moduleRef.createNestApplication();
    await app.listen(0, '127.0.0.1');
    base = await app.getUrl();
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    vi.clearAllMocks();
    admission.start.mockResolvedValue({ id: 'job-1' });
  });

  const post = async (payload: unknown, authorization?: string): Promise<number> => {
    const response = await fetch(`${base}/internal/research/deep/jobs`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(authorization === undefined ? {} : { authorization }),
      },
      body: JSON.stringify(payload),
    });
    return response.status;
  };

  it('is guarded by the service token only', () => {
    expect(Reflect.getMetadata('__guards__', DeepResearchInternalController)).toContain(
      ServiceTokenGuard,
    );
    expect(Reflect.getMetadata('path', DeepResearchInternalController)).toBe(
      'internal/research/deep',
    );
  });

  it('refuses a call with no token, a user token or a wrong token, and starts nothing', async () => {
    expect(await post(body)).toBe(401);
    expect(await post(body, 'Bearer abc')).toBe(401);
    expect(await post(body, `Service ${'x'.repeat(32)}`)).toBe(401);
    expect(admission.start).not.toHaveBeenCalled();
  });

  it('starts a CHAT job keyed by the user message, with the picked model stored', async () => {
    expect(await post(body, `Service ${'t'.repeat(32)}`)).toBe(202);

    expect(admission.start).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'user-1',
        origin: 'CHAT',
        requestKey: 'chat:msg-1',
        threadId: 'thread-1',
        chatUserMessageId: 'msg-1',
        chatAssistantMessageId: 'msg-2',
        model: { provider: 'gemini', model: 'gemini-pro' },
        confirmedPaid: false,
      }),
    );
  });

  it('passes the shown price along with a confirmation, and nothing is believed without it', async () => {
    await post(
      { ...body, confirmedPaid: true, confirmedPriceMicroUsd: 1_000_000 },
      `Service ${'t'.repeat(32)}`,
    );
    expect(admission.start).toHaveBeenCalledWith(
      expect.objectContaining({ confirmedPaid: true, confirmedPriceMicroUsd: 1_000_000 }),
    );
  });

  it.each([
    ['a missing model', { ...body, model: undefined }],
    ['a model with a space', { ...body, model: { provider: 'a', model: 'b c' } }],
    ['an unknown field', { ...body, plan: 'unlimited' }],
    ['no user', { ...body, userId: undefined }],
    ['a short topic', { ...body, topic: 'x' }],
    ['a message id with a slash', { ...body, userMessageId: 'a/b' }],
  ])('refuses %s before admission', async (_name, payload) => {
    expect(await post(payload, `Service ${'t'.repeat(32)}`)).toBe(400);
    expect(admission.start).not.toHaveBeenCalled();
  });

  it('has the guard class itself reject a missing header', () => {
    const guard: CanActivate = new ServiceTokenGuard();
    const context = { switchToHttp: () => ({ getRequest: () => ({ headers: {} }) }) } as never;
    expect(() => guard.canActivate(context)).toThrow(UnauthorizedException);
  });
});

describe('internal cancel for chat-service', () => {
  let app: INestApplication;
  let base = '';

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [InternalTestModule] }).compile();
    app = moduleRef.createNestApplication();
    await app.listen(0, '127.0.0.1');
    base = await app.getUrl();
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    vi.clearAllMocks();
    jobs.cancel.mockResolvedValue({ id: 'job-1', status: 'CANCELLED' });
  });

  const cancel = async (id: string, payload: unknown, authorization?: string): Promise<number> => {
    const response = await fetch(`${base}/internal/research/deep/jobs/${id}/cancel`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(authorization === undefined ? {} : { authorization }),
      },
      body: JSON.stringify(payload),
    });
    return response.status;
  };

  it('refuses a call with no token or a wrong token and cancels nothing', async () => {
    expect(await cancel('job-1', { userId: 'user-1' })).toBe(401);
    expect(await cancel('job-1', { userId: 'user-1' }, `Service ${'x'.repeat(32)}`)).toBe(401);
    expect(jobs.cancel).not.toHaveBeenCalled();
  });

  it('cancels as the named user, so the user own rules apply (another user is a 404 there)', async () => {
    expect(await cancel('job-1', { userId: 'user-1' }, `Service ${'t'.repeat(32)}`)).toBe(200);
    expect(jobs.cancel).toHaveBeenCalledWith('user-1', 'job-1');
  });

  it('repeats safely: the second call asks the same service and answers the same', async () => {
    const token = `Service ${'t'.repeat(32)}`;
    expect(await cancel('job-1', { userId: 'user-1' }, token)).toBe(200);
    expect(await cancel('job-1', { userId: 'user-1' }, token)).toBe(200);
    expect(jobs.cancel).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['no user', {}],
    ['an unknown field', { userId: 'user-1', force: true }],
  ])('refuses %s', async (_name, payload) => {
    expect(await cancel('job-1', payload, `Service ${'t'.repeat(32)}`)).toBe(400);
    expect(jobs.cancel).not.toHaveBeenCalled();
  });

  it('refuses a job id with a slash or a dot path', async () => {
    expect(
      await cancel('..%2Fx', { userId: 'user-1' }, `Service ${'t'.repeat(32)}`),
    ).toBeGreaterThanOrEqual(400);
    expect(jobs.cancel).not.toHaveBeenCalled();
  });
});

describe('the exact body chat-service builds', () => {
  let app: INestApplication;
  let base = '';

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [InternalTestModule] }).compile();
    app = moduleRef.createNestApplication();
    await app.listen(0, '127.0.0.1');
    base = await app.getUrl();
  });

  afterAll(async () => {
    await app.close();
  });

  // Copied from chat-service's startJob (clients/deep-research.client.ts): the body is the start body without
  // `requestKey`, plus `idempotencyKey`. A change there must change this body and the schema together.
  const chatBody = {
    userId: 'user-1',
    threadId: 'thread-1',
    userMessageId: 'msg-1',
    assistantMessageId: null,
    topic: 'solar panel recycling',
    contextSummary: 'earlier turns',
    language: 'en',
    model: { provider: 'gemini', model: 'gemini-pro' },
    confirmedPaid: true,
    confirmedPriceMicroUsd: 500_000,
    idempotencyKey: 'chat:user-1:req-1',
  };

  it('parses, and the chat key is the request key', () => {
    const parsed = internalStartDeepJobSchema.safeParse(chatBody);
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      const request = chatStartRequestOf(parsed.data);
      expect(request.requestKey).toBe('chat:user-1:req-1');
      expect(request.chatAssistantMessageId).toBeNull();
      expect(request.model).toEqual({ provider: 'gemini', model: 'gemini-pro' });
    }
  });

  it('falls back to chat:<userMessageId> without a key, and refuses a key that is not a chat key', () => {
    const { idempotencyKey: _unused, ...withoutKey } = chatBody;
    const parsed = internalStartDeepJobSchema.parse(withoutKey);
    expect(chatStartRequestOf(parsed).requestKey).toBe('chat:msg-1');
    expect(
      internalStartDeepJobSchema.safeParse({ ...chatBody, idempotencyKey: 'page:user-1:abcdefgh' })
        .success,
    ).toBe(false);
    expect(
      internalStartDeepJobSchema.safeParse({ ...chatBody, idempotencyKey: 'chat:a b c d e f' })
        .success,
    ).toBe(false);
  });

  it('is accepted through the real route', async () => {
    admission.start.mockResolvedValue({ id: 'job-1' });
    const response = await fetch(`${base}/internal/research/deep/jobs`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Service ${'t'.repeat(32)}` },
      body: JSON.stringify(chatBody),
    });
    expect(response.status).toBe(202);
    expect(admission.start).toHaveBeenCalledWith(
      expect.objectContaining({ requestKey: 'chat:user-1:req-1' }),
    );
  });
});
