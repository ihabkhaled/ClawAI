import { HttpStatus } from '@nestjs/common';

// invariant(protocol): the HTTP status each named stream error stands for, so the retry rules stay the same.
export const STREAM_ERROR_STATUS: ReadonlyMap<string, number> = new Map([
  ['overloaded_error', 529],
  ['api_error', HttpStatus.INTERNAL_SERVER_ERROR],
  ['server_error', HttpStatus.INTERNAL_SERVER_ERROR],
  ['rate_limit_error', HttpStatus.TOO_MANY_REQUESTS],
  ['rate_limit_exceeded', HttpStatus.TOO_MANY_REQUESTS],
  ['invalid_request_error', HttpStatus.BAD_REQUEST],
]);

// invariant(protocol): a provider that will not stream this model says so in its refusal; the call is then sent
// buffered. A refused request is not billed.
export const STREAM_REFUSAL_PATTERN = /\bstream(?:ing|_options)?\b/iu;
