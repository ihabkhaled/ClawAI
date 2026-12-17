import { HttpStatus } from '@nestjs/common';
import { ExecutionContextHost } from '@nestjs/core/helpers/execution-context-host';

import { BusinessException } from '../../../common/errors/business.exception';
import { GlobalExceptionFilter } from '../global-exception.filter';

describe('GlobalExceptionFilter: registry-setting refusals (rule 76)', () => {
  const filter = new GlobalExceptionFilter();

  function send(exception: unknown): { status: unknown; body: Record<string, unknown> } {
    const response = { status: vi.fn(), json: vi.fn(), headersSent: false };
    response.status.mockReturnValue(response);
    filter.catch(exception, new ExecutionContextHost([{}, response, vi.fn()]));
    return { status: response.status.mock.calls[0]?.[0], body: response.json.mock.calls[0]?.[0] };
  }

  it('copies the bounds and the current version of a refused setting onto the body', () => {
    const sent = send(
      new BusinessException('Out of bounds', 'SETTING_OUT_OF_BOUNDS', HttpStatus.BAD_REQUEST, {
        min: 30,
        max: 90,
        currentVersion: 2,
      }),
    );

    expect(sent.status).toBe(400);
    expect(sent.body).toMatchObject({
      statusCode: 400,
      message: 'Out of bounds',
      code: 'SETTING_OUT_OF_BOUNDS',
      min: 30,
      max: 90,
      currentVersion: 2,
    });
  });

  it('never copies any other detail onto the body', () => {
    const sent = send(
      new BusinessException('Nope', 'SOME_CODE', HttpStatus.CONFLICT, {
        currentVersion: 5,
        internalUserId: 'u-1',
      }),
    );

    expect(sent.body['currentVersion']).toBe(5);
    expect(sent.body).not.toHaveProperty('internalUserId');
  });

  it('adds no setting field to an exception without details', () => {
    const sent = send(new BusinessException('Nope', 'SOME_CODE', HttpStatus.BAD_REQUEST));

    expect(sent.body).not.toHaveProperty('min');
    expect(sent.body).not.toHaveProperty('max');
    expect(sent.body).not.toHaveProperty('currentVersion');
  });

  it('carries exactly the four Deep research figures of a consent or refusal, and nothing else', () => {
    const sent = send(
      new BusinessException('k', 'DEEP_RESEARCH_CONSENT_REQUIRED', HttpStatus.CONFLICT, {
        priceMicroUsd: 1_500_000,
        used: 5,
        limit: 5,
        creditAvailableMicroUsd: 9_000_000,
        remaining: 0,
        userId: 'u-1',
      }),
    );

    expect(sent.status).toBe(409);
    expect(sent.body).toMatchObject({
      priceMicroUsd: 1_500_000,
      used: 5,
      limit: 5,
      creditAvailableMicroUsd: 9_000_000,
    });
    expect(sent.body).not.toHaveProperty('remaining');
    expect(sent.body).not.toHaveProperty('userId');
  });

  it('keeps a null limit (no cap) on the body', () => {
    const sent = send(
      new BusinessException('k', 'DEEP_RESEARCH_NO_CREDIT_OR_LIMIT', HttpStatus.PAYMENT_REQUIRED, {
        priceMicroUsd: 0,
        used: 0,
        limit: null,
        creditAvailableMicroUsd: 0,
      }),
    );

    expect(sent.body['limit']).toBeNull();
    expect(sent.body).not.toHaveProperty('min');
  });
});
