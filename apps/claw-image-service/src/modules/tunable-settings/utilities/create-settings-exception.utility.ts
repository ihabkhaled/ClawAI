import type { HttpException } from '@nestjs/common';
import type { TunableSettingsFailure } from '@claw/shared-settings-nest';

import { BusinessException } from '../../../common/errors';

/** A refused settings call, in this service's own error shape (message, machine code, status). */
export function createSettingsException(failure: TunableSettingsFailure): HttpException {
  return new BusinessException(failure.message, failure.code, failure.status, failure.details);
}
