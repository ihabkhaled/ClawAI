import { ForbiddenException } from '@nestjs/common';

import { AppConfig } from '../../../../app/config/app.config';
import { ThreadBudgetClient } from '../thread-budget.client';

// threads-service can only tell the owner why when this hop keeps auth-service's body (ADR-242).
describe('ThreadBudgetClient refusals the owner must be able to read', () => {
  beforeEach(() => {
    vi.spyOn(AppConfig, 'get').mockReturnValue({
      AUTH_SERVICE_URL: 'https://auth-service:4001',
      INTER_SERVICE_AUTH_TOKEN: 'x'.repeat(32),
    } as never);
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  async function reserveAgainst(body: unknown): Promise<ForbiddenException> {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(new Response(JSON.stringify(body), { status: 403 })),
    );
    const error: unknown = await new ThreadBudgetClient().reserve('owner-1', 'request-1', 2).then(
      () => null,
      (reason: unknown) => reason,
    );
    expect(error).toBeInstanceOf(ForbiddenException);
    return error as ForbiddenException;
  }

  it.each([
    ['FEATURE_NOT_PERMITTED', 'ROLE', 'HIDDEN'],
    ['FEATURE_NOT_IN_PLAN', 'PLAN_LOCKED', 'LOCKED'],
    ['FEATURE_NOT_IN_PLAN', 'PLAN_HIDDEN', 'HIDDEN'],
    ['FEATURE_PLATFORM_CLOSED', 'PLATFORM_CLOSED', 'HIDDEN'],
  ])('forwards %s (%s)', async (code, reason, featureState) => {
    const body = {
      statusCode: 403,
      code,
      message: 'Refused.',
      feature: 'THREAD_GENERATION',
      featureState,
      reason,
    };

    const refused = await reserveAgainst(body);

    expect(refused.getResponse()).toEqual(body);
  });

  it('forwards a monthly Thread allowance of zero, which names no other feature', async () => {
    const body = {
      statusCode: 403,
      code: 'THREAD_ALLOWANCE_UNAVAILABLE',
      message: 'Your plan allows no Thread generations a month.',
      feature: 'THREAD_GENERATION',
      reason: 'FEATURE_DISABLED',
      used: 0,
      limit: 0,
      window: 'MONTH',
    };

    expect((await reserveAgainst(body)).getResponse()).toMatchObject(body);
  });

  it('forwards a mode the plan switches off, so the owner reads which one', async () => {
    const body = {
      statusCode: 403,
      code: 'THREAD_ALLOWANCE_UNAVAILABLE',
      message: 'Your plan does not include Judge review, which Thread generation needs.',
      feature: 'JUDGE_MODE',
      reason: 'FEATURE_DISABLED',
      used: 0,
      limit: 0,
      window: null,
    };

    expect((await reserveAgainst(body)).getResponse()).toMatchObject(body);
  });

  it('answers the plain refusal for an unknown body and passes none of it on', async () => {
    const refused = await reserveAgainst({ code: 'SOMETHING_ELSE', secret: 'internal' });

    expect(refused.getResponse()).toMatchObject({ message: 'Threads generation is not permitted' });
    expect(JSON.stringify(refused.getResponse())).not.toContain('internal');
  });
});
