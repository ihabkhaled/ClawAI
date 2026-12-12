import type { HttpStatus } from '@nestjs/common';
import type { TunableSettingsFailure } from '@claw/shared-settings-nest';

import { BusinessException } from '../../../common/errors';

/**
 * A refused registry write as this service's own `BusinessException`. `details` carries only `min`, `max` and
 * `currentVersion`; the global exception filter puts those three, and nothing else, on the response body.
 */
export function toSettingsException(failure: TunableSettingsFailure): BusinessException {
  return new BusinessException(
    failure.message,
    failure.code,
    failure.status as HttpStatus,
    failure.details,
  );
}
