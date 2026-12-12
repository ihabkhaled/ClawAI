import { HttpStatus } from '@nestjs/common';
import { ExecutionContextHost } from '@nestjs/core/helpers/execution-context-host';
import { describe, expect, it, vi } from 'vitest';

import { BusinessException } from '../../../common/errors';
import { GlobalExceptionFilter } from '../global-exception.filter';

function send(exception: unknown): Record<string, unknown> {
  const response = { status: vi.fn(), json: vi.fn() };
  response.status.mockReturnValue(response);
  new GlobalExceptionFilter().catch(exception, new ExecutionContextHost([{}, response, vi.fn()]));
  return response.json.mock.calls[0]?.[0] as Record<string, unknown>;
}

describe('GlobalExceptionFilter: refused registry-setting write (rule 76)', () => {
  it('carries the bounds and the current version, and nothing else from details', () => {
    const body = send(
      new BusinessException('Out of range', 'SETTING_OUT_OF_RANGE', HttpStatus.BAD_REQUEST, {
        min: 2,
        max: 10,
        currentVersion: 4,
        internalFigure: 99,
      }),
    );

    expect(body).toMatchObject({
      statusCode: 400,
      message: 'Out of range',
      code: 'SETTING_OUT_OF_RANGE',
      min: 2,
      max: 10,
      currentVersion: 4,
    });
    expect(body).not.toHaveProperty('internalFigure');
    expect(body).not.toHaveProperty('details');
  });

  it('adds nothing when a business exception has no details', () => {
    const body = send(new BusinessException('Nope', 'NOPE', HttpStatus.CONFLICT));

    expect(body).not.toHaveProperty('min');
    expect(body).not.toHaveProperty('max');
    expect(body).not.toHaveProperty('currentVersion');
  });
});
