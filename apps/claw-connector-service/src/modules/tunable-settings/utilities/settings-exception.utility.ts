import { HttpException } from '@nestjs/common';
import type { TunableSettingsFailure } from '@claw/shared-settings-nest';

/** A refused change, with the bounds (400) or the current version (409) and nothing else. */
export function toSettingsHttpException(failure: TunableSettingsFailure): HttpException {
  const { min, max, currentVersion } = failure.details;
  const details = {
    ...(typeof min === 'number' ? { min } : {}),
    ...(typeof max === 'number' ? { max } : {}),
    ...(typeof currentVersion === 'number' ? { currentVersion } : {}),
  };
  return new HttpException(
    { message: failure.message, code: failure.code, statusCode: failure.status, ...details },
    failure.status,
  );
}
