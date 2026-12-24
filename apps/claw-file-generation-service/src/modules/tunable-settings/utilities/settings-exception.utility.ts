import type { HttpStatus } from '@nestjs/common';
import type { TunableSettingsFailure } from '@claw/shared-settings-nest';

import { BusinessException } from '../../../common/errors';

/** A refused settings write as this service's own exception; the filter sends only the bounds and version. */
export function toSettingsException(failure: TunableSettingsFailure): BusinessException {
  return new BusinessException(
    failure.message,
    failure.code,
    failure.status as HttpStatus,
    failure.details,
  );
}
