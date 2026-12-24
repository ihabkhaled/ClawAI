import type { HttpStatus } from '@nestjs/common';
import type { TunableSettingsFailure } from '@claw/shared-settings-nest';

import { BusinessException } from '../../../common/errors/business.exception';

/** A refused settings call; the global exception filter puts only the bounds and the version on the wire. */
export function createSettingsException(failure: TunableSettingsFailure): BusinessException {
  return new BusinessException(
    failure.message,
    failure.code,
    failure.status as HttpStatus,
    failure.details,
  );
}
