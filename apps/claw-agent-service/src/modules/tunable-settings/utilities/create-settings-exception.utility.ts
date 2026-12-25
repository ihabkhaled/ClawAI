import type { HttpStatus } from '@nestjs/common';
import type { TunableSettingsFailure } from '@claw/shared-settings-nest';

import { BusinessException } from '../../../common/errors/business.exception';

/**
 * The service's own exception for a refused settings call. `details` travels with it so the global exception
 * filter can copy the three figures the admin page reads (`min`, `max`, `currentVersion`) and nothing else.
 */
export function createSettingsException(failure: TunableSettingsFailure): BusinessException {
  return new BusinessException(
    failure.message,
    failure.code,
    failure.status as HttpStatus,
    failure.details,
  );
}
