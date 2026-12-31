import { HttpStatus } from '@nestjs/common';

import { STREAM_ERROR_STATUS } from '../constants/streamed-reply.constants';
import { toProviderHttpFailure } from './provider-http-failure.utility';
import { providerFailureCode } from './runtime-v2-provider-failure.utility';

export function asObject(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

export function asList(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

export function asText(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

/** An error frame inside a 200 stream, raised as the HTTP failure the buffered call would have raised. */
export function streamedFailure(error: Record<string, unknown>): Error {
  const named = STREAM_ERROR_STATUS.get(asText(error['type']) ?? asText(error['code']) ?? '');
  const status =
    typeof error['code'] === 'number' ? error['code'] : (named ?? HttpStatus.INTERNAL_SERVER_ERROR);
  return toProviderHttpFailure({
    status,
    body: { error },
    failureCode: providerFailureCode(status),
    fallbackMessage: `The provider stream reported status ${String(status)}`,
  });
}
