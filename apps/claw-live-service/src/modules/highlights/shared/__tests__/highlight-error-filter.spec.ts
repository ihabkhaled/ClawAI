import type { ArgumentsHost } from '@nestjs/common';
import { HighlightErrorCode } from '@claw/shared-types';

import { HighlightError } from '../../contracts/errors/highlight.error';
import { HighlightErrorFilter } from '../filters/highlight-error.filter';

/** What the filter answers for one code. */
function answer(code: HighlightErrorCode): { status: number; body: unknown } {
  const sent: { status: number; body: unknown } = { status: 0, body: null };
  const response = {
    status(status: number) {
      sent.status = status;
      return response;
    },
    json(body: unknown) {
      sent.body = body;
    },
  };
  const host = { switchToHttp: () => ({ getResponse: () => response }) };
  new HighlightErrorFilter().catch(new HighlightError(code), host as unknown as ArgumentsHost);
  return sent;
}

describe('the Highlight error filter', () => {
  it.each([
    [HighlightErrorCode.HIGHLIGHT_BILLING_UNAVAILABLE, 503],
    [HighlightErrorCode.HIGHLIGHT_CAPACITY, 503],
    [HighlightErrorCode.HIGHLIGHT_YOUTUBE_DUPLICATE_PUBLICATION, 409],
    [HighlightErrorCode.HIGHLIGHT_YOUTUBE_CHANNEL_TAKEN, 409],
    [HighlightErrorCode.HIGHLIGHT_YOUTUBE_REAUTH_REQUIRED, 409],
    [HighlightErrorCode.HIGHLIGHT_YOUTUBE_OUTCOME_UNKNOWN, 409],
    [HighlightErrorCode.HIGHLIGHT_YOUTUBE_DAILY_LIMIT, 429],
    [HighlightErrorCode.HIGHLIGHT_YOUTUBE_QUOTA_EXHAUSTED, 429],
    [HighlightErrorCode.HIGHLIGHT_NOT_FOUND, 404],
    [HighlightErrorCode.HIGHLIGHT_SOURCE_UNSUPPORTED, 422],
  ])('answers %s with %i', (code, status) => {
    expect(answer(code)).toEqual({
      status,
      body: { statusCode: status, message: code, errorCode: code },
    });
  });
});
