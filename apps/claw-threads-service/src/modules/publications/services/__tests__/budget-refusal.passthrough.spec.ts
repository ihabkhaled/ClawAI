import { ForbiddenException } from '@nestjs/common';

import { AppConfig } from '../../../../app/config/app.config';
import { ThreadsFormatClient } from '../../../publication-format/services/threads-format.client';
import { ThreadsGenerationClient } from '../threads-generation.client';

/** auth-service's two 403 shapes, as thread-generation-service forwards them (ADR-242). */
const planLocked = {
  statusCode: 403,
  code: 'FEATURE_NOT_IN_PLAN',
  message: 'Your plan does not include Thread generation.',
  feature: 'THREAD_GENERATION',
  featureState: 'LOCKED',
  reason: 'PLAN_LOCKED',
};
const roleDenied = {
  ...planLocked,
  code: 'FEATURE_NOT_PERMITTED',
  featureState: 'HIDDEN',
  reason: 'ROLE',
};
const noMonthlyThreads = {
  statusCode: 403,
  code: 'THREAD_ALLOWANCE_UNAVAILABLE',
  message: 'Your plan allows no Thread generations a month.',
  feature: 'THREAD_GENERATION',
  reason: 'FEATURE_DISABLED',
  used: 0,
  limit: 0,
  window: 'MONTH',
};

const calls = {
  'a start': () => new ThreadsGenerationClient().retry('j1', 'o1', { idempotencyKey: 'k' }),
  'a formatting pass': () => new ThreadsFormatClient().preview({ ownerId: 'o1' } as never),
};

describe.each(Object.entries(calls))('a budget refusal on %s', (_name, call) => {
  beforeEach(() => {
    vi.spyOn(AppConfig, 'get').mockReturnValue({
      THREAD_GENERATION_SERVICE_URL: 'http://thread-generation-service:4020',
      INTER_SERVICE_AUTH_TOKEN: 'x'.repeat(32),
    } as never);
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  async function refusalFor(body: unknown): Promise<ForbiddenException> {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(new Response(JSON.stringify(body), { status: 403 })),
    );
    const error: unknown = await call().then(
      () => null,
      (reason: unknown) => reason,
    );
    expect(error).toBeInstanceOf(ForbiddenException);
    return error as ForbiddenException;
  }

  it.each([planLocked, roleDenied])(
    'keeps $code with its reason and state, and is never turned into an allowance message',
    async (body) => {
      const refused = await refusalFor(body);

      expect(refused.getResponse()).toMatchObject({
        statusCode: 403,
        code: body.code,
        reason: body.reason,
        featureState: body.featureState,
        feature: 'THREAD_GENERATION',
      });
    },
  );

  it('keeps a used-up lifetime allowance with its numbers and window', async () => {
    const refused = await refusalFor({
      ...noMonthlyThreads,
      message: 'Your plan allows 1 Thread generation for the life of the account.',
      reason: 'FEATURE_TRIAL_EXHAUSTED',
      used: 1,
      limit: 1,
      window: 'LIFETIME',
    });

    expect(refused.getResponse()).toMatchObject({
      code: 'THREAD_GENERATION_ALLOWANCE_UNAVAILABLE',
      feature: 'THREAD_GENERATION',
      used: 1,
      limit: 1,
      window: 'LIFETIME',
    });
  });

  it('says the monthly allowance is zero, with its numbers, instead of naming other features', async () => {
    const refused = await refusalFor(noMonthlyThreads);

    expect(refused.getResponse()).toMatchObject({
      code: 'THREAD_GENERATION_ALLOWANCE_UNAVAILABLE',
      message: 'Your plan allows no Thread generations a month.',
      feature: 'THREAD_GENERATION',
      used: 0,
      limit: 0,
      window: 'MONTH',
    });
  });

  // Only the Thread allowance limits a Thread (ADR-242): no refusal may send the owner looking for
  // research, Judge or Critic in their plan.
  it('never blames research, Judge or Critic for a 403 that names no cause', async () => {
    const refused = await refusalFor({ statusCode: 403, message: 'Forbidden' });

    expect(refused.getResponse()).toMatchObject({ statusCode: 403 });
    expect(JSON.stringify(refused.getResponse())).not.toMatch(/research|judge|critic/iu);
  });
});
