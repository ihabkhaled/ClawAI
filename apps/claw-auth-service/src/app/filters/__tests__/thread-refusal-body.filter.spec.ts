// The thread budget's refusals say WHICH allowance, how much of it is used and whether to offer an
// upgrade. Thread generation parses those fields off the wire, so a filter that forwards only
// `message` and `code` turns every refusal into the generic one (found live, 2026-11-30).
import { ForbiddenException } from '@nestjs/common';
import { ExecutionContextHost } from '@nestjs/core/helpers/execution-context-host';
import { FeatureDenialReason, ProductFeature, resolveFeatureAccess } from '@claw/shared-types';
import { vi } from 'vitest';

import {
  threadAccessRefusal,
  threadAllowanceRefusal,
} from '../../../modules/credit/utilities/thread-job-budget-refusal.utility';
import { GlobalExceptionFilter } from '../global-exception.filter';

function bodyOf(exception: unknown): Record<string, unknown> {
  const response = { status: vi.fn(), json: vi.fn(), setHeader: vi.fn() };
  response.status.mockReturnValue(response);
  new GlobalExceptionFilter({ record: vi.fn().mockResolvedValue(undefined) }).catch(
    exception,
    new ExecutionContextHost([{}, response, vi.fn()]),
  );
  return response.json.mock.calls[0]?.[0] as Record<string, unknown>;
}

describe('GlobalExceptionFilter thread budget refusals', () => {
  it('sends the allowance, its figures and its window', () => {
    const body = bodyOf(
      threadAllowanceRefusal({
        allowed: false,
        reason: 'FEATURE_TRIAL_EXHAUSTED',
        used: 3,
        limit: 3,
        window: 'MONTH',
      }),
    );

    expect(body).toMatchObject({
      statusCode: 403,
      code: 'THREAD_ALLOWANCE_UNAVAILABLE',
      feature: 'THREAD_GENERATION',
      reason: 'FEATURE_TRIAL_EXHAUSTED',
      used: 3,
      limit: 3,
      window: 'MONTH',
    });
  });

  it('sends whether a plan refusal is locked or hidden', () => {
    const decision = resolveFeatureAccess({
      feature: ProductFeature.THREAD_GENERATION,
      isAdmin: false,
      permissions: ['THREAD_GENERATION_USE' as never],
      planState: 'LOCKED' as never,
      platformOpen: true,
    });

    expect(bodyOf(threadAccessRefusal(decision, FeatureDenialReason.PLAN_LOCKED))).toMatchObject({
      code: 'FEATURE_NOT_IN_PLAN',
      feature: 'THREAD_GENERATION',
      featureState: 'LOCKED',
      reason: 'PLAN_LOCKED',
    });
  });

  it('copies those fields for the refusal codes only, and nothing else of any body', () => {
    const unrelated = bodyOf(
      new ForbiddenException({ code: 'OTHER', message: 'no', feature: 'x', used: 1, secret: 's' }),
    );
    const refusal = bodyOf(
      new ForbiddenException({
        code: 'THREAD_ALLOWANCE_UNAVAILABLE',
        message: 'no',
        userId: 'u-1',
        secret: 's',
      }),
    );

    expect(unrelated).not.toHaveProperty('feature');
    expect(unrelated).not.toHaveProperty('used');
    expect(unrelated).not.toHaveProperty('secret');
    expect(refusal).not.toHaveProperty('secret');
    expect(refusal).not.toHaveProperty('userId');
  });
});
