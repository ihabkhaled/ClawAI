import { HttpStatus } from '@nestjs/common';

import { BusinessException } from '../../errors/business.exception';
import { describeErrorForLog, describeFetchFailure } from '../describe-fetch-failure.utility';

const DRIVER_TEXT =
  'Invalid `prisma.pageCache.upsert()` invocation: Database error. Code: `22021`. Message: `invalid byte sequence for encoding "UTF8": 0x00`';

function fetchFailed(message: string): BusinessException {
  return new BusinessException('research.fetch.failed', 'FETCH_FAILED', HttpStatus.BAD_GATEWAY, {
    url: 'https://site.example/x',
    message,
  });
}

describe('describeFetchFailure (what a user may read)', () => {
  it('says the HTTP status a site answered, not "Business Exception"', () => {
    const error = fetchFailed(
      'No fetch strategy could serve /x (1 tried: direct=NOT_FOUND HTTP 404)',
    );

    expect(error.message).toBe('Business Exception');
    expect(describeFetchFailure(error)).toBe('The server answered HTTP 404.');
  });

  it.each([
    [DRIVER_TEXT, 'It could not be processed.'],
    ['(data.data ?? []).map is not a function', 'It could not be processed.'],
    ['connect ECONNREFUSED 10.1.2.3:5432', 'It could not be reached.'],
    ['connection reset', 'It could not be reached.'],
    ['getaddrinfo ENOTFOUND internal-host', 'It could not be reached.'],
    ['The operation was aborted due to timeout', 'It did not answer in time.'],
    ['Host internal-host resolves to a private/loopback address', 'The address is not allowed.'],
    ['Response exceeds max size (10 bytes)', 'It is too large to read.'],
    ['x (1 tried: direct=CAPTCHA)', 'The site asked for a human check.'],
    ['Brave search failed: HTTP 503', 'The server answered HTTP 503.'],
  ])('never repeats the raw text of %s', (raw, sentence) => {
    expect(describeFetchFailure(new Error(raw))).toBe(sentence);
    expect(describeFetchFailure(fetchFailed(raw))).toBe(sentence);
  });

  it('gives a sentence back unchanged when it is already one of its own', () => {
    for (const raw of [DRIVER_TEXT, 'ECONNRESET', 'HTTP 500', 'timeout', 'CAPTCHA']) {
      const sentence = describeFetchFailure(new Error(raw));
      expect(describeFetchFailure(fetchFailed(sentence))).toBe(sentence);
    }
  });

  it('keeps the fixed reason of a plan refusal and of a failed search', () => {
    for (const code of ['PLAN_FEATURE_DISABLED', 'SEARCH_FAILED']) {
      const error = new BusinessException('k', code, HttpStatus.FORBIDDEN, {
        message: 'Provider Brave failed: The server answered HTTP 500.',
      });
      expect(describeFetchFailure(error)).toBe(
        'Provider Brave failed: The server answered HTTP 500.',
      );
    }
  });

  it('falls back to the error code when the exception carries no reason', () => {
    const error = new BusinessException(
      'research.fetch.robotsDisallowed',
      'FETCH_ROBOTS_DISALLOWED',
    );

    expect(describeFetchFailure(error)).toBe('FETCH_ROBOTS_DISALLOWED');
  });

  it('survives a non-error', () => {
    expect(describeFetchFailure('nope')).toBe('It could not be processed.');
  });

  it('keeps the raw text for the logs', () => {
    expect(describeErrorForLog(new Error(DRIVER_TEXT))).toBe(DRIVER_TEXT);
    expect(describeErrorForLog(fetchFailed('socket hang up'))).toBe('socket hang up');
    expect(describeErrorForLog('nope')).toBe('Unknown error');
  });
});
