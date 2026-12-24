import { HttpException } from '@nestjs/common';
import type { TunableSettingsFailure } from '@claw/shared-settings-nest';

import { codedErrorBody } from '../../../common/utilities/coded-error-body.utility';

/**
 * The service's own error for a refused settings change: the body shape every incident route uses
 * (`message`, `code`, `statusCode`) plus the bounds (400) or the current version (409), so the admin page can
 * say "between 3 and 10" or reload. Nothing else from `details` reaches the body.
 */
export function toSettingsHttpException(failure: TunableSettingsFailure): HttpException {
  const { min, max, currentVersion } = failure.details;
  const details: Record<string, number> = {
    ...(typeof min === 'number' ? { min } : {}),
    ...(typeof max === 'number' ? { max } : {}),
    ...(typeof currentVersion === 'number' ? { currentVersion } : {}),
  };
  return new HttpException(
    codedErrorBody(failure.message, failure.code, failure.status, details),
    failure.status,
  );
}
