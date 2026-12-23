import { HttpStatus, NotFoundException } from '@nestjs/common';
import { ExecutionContextHost } from '@nestjs/core/helpers/execution-context-host';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { BusinessException } from '../../../common/errors';
import { GlobalExceptionFilter } from '../global-exception.filter';

// The error body-parser throws, built the way `http-errors` builds it.
function middlewareError(status: number, expose: boolean, message: string): Error {
  return Object.assign(new Error(message), { status, statusCode: status, expose });
}

describe('GlobalExceptionFilter', () => {
  let filter: GlobalExceptionFilter;
  let logError: ReturnType<typeof vi.spyOn>;

  function send(exception: unknown): { status: unknown; body: Record<string, unknown> } {
    const response = { status: vi.fn(), json: vi.fn() };
    response.status.mockReturnValue(response);
    filter.catch(exception, new ExecutionContextHost([{}, response, vi.fn()]));
    return { status: response.status.mock.calls[0]?.[0], body: response.json.mock.calls[0]?.[0] };
  }

  beforeEach(() => {
    filter = new GlobalExceptionFilter();
    logError = vi.spyOn(filter['logger'], 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  // An exported answer over Express's default body limit used to come back as
  // a 500, so the user saw "server error" for a request that was simply too big.
  it.each([
    [HttpStatus.PAYLOAD_TOO_LARGE, 'request entity too large'],
    [HttpStatus.BAD_REQUEST, 'Unexpected token } in JSON at position 9'],
    [HttpStatus.UNSUPPORTED_MEDIA_TYPE, 'unsupported charset "UTF-7"'],
  ])('returns the %i a body-parser error carries', (status, message) => {
    const sent = send(middlewareError(status, true, message));

    expect(sent.status).toBe(status);
    expect(sent.body).toMatchObject({ statusCode: status, message });
    expect(logError).not.toHaveBeenCalled();
  });

  it.each([
    [
      'a 5xx middleware error',
      middlewareError(HttpStatus.SERVICE_UNAVAILABLE, true, 'upstream down'),
    ],
    [
      'a 4xx error not marked safe to show',
      middlewareError(HttpStatus.NOT_FOUND, false, '/srv/secret'),
    ],
    ['a plain error', new Error('database exploded')],
    ['a non-error value shaped like one', { status: 413, expose: true, message: 'x' }],
  ])('keeps %s a 500 without leaking its message', (_label, exception) => {
    const sent = send(exception);

    expect(sent.status).toBe(HttpStatus.INTERNAL_SERVER_ERROR);
    expect(sent.body).toMatchObject({ message: 'Internal server error' });
  });

  it('sends the numbers of a refused allowance, and nothing else from the details', () => {
    const details = { used: 15, limit: 15, planId: 'internal' };
    const sent = send(new BusinessException('Used up', 'FILE_ALLOWANCE_EXHAUSTED', 429, details));

    expect(sent.body).toMatchObject({ code: 'FILE_ALLOWANCE_EXHAUSTED', used: 15, limit: 15 });
    expect(sent.body).not.toHaveProperty('planId');
  });

  it('sends the window of a refused allowance only when it is a word', () => {
    const body = (window: unknown) =>
      send(new BusinessException('x', 'FILE_ALLOWANCE_EXHAUSTED', 429, { used: 1, window })).body;

    expect(body('HOUR')).toMatchObject({ used: 1, window: 'HOUR' });
    expect(body(null)).not.toHaveProperty('window');
    expect(body({ planId: 'internal' })).not.toHaveProperty('window');
  });

  it('still maps an HttpException to its own status', () => {
    const sent = send(new NotFoundException('File generation not found'));

    expect(sent.status).toBe(HttpStatus.NOT_FOUND);
    expect(sent.body).toMatchObject({ message: 'File generation not found' });
  });
});
