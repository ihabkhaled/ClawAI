import { HttpException } from '@nestjs/common';
import type { TunableSettingsFailure } from '@claw/shared-settings-nest';

function isBound(value: unknown): value is number | string | null {
  return value === null || typeof value === 'number' || typeof value === 'string';
}

/**
 * A refused settings call. This service has no global exception filter, so Nest sends this body as it
 * is: the message, the machine `code` and only the three details the admin page reads. Anything else
 * on `details` is dropped.
 */
export function createSettingsException(failure: TunableSettingsFailure): HttpException {
  const body: Record<string, unknown> = {
    statusCode: failure.status,
    message: failure.message,
    code: failure.code,
  };
  const { min, max, currentVersion } = failure.details;
  if (isBound(min)) body['min'] = min;
  if (isBound(max)) body['max'] = max;
  if (typeof currentVersion === 'number') body['currentVersion'] = currentVersion;
  return new HttpException(body, failure.status);
}
