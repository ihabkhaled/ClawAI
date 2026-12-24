import { type HttpStatus } from '@nestjs/common';

import { BusinessException } from '../../../common/errors/business.exception';
import type { DeliveryErrorCode } from '../enums/delivery-error-code.enum';

export function deliveryError(
  code: DeliveryErrorCode,
  status: HttpStatus,
  details?: Record<string, unknown>,
): BusinessException {
  return new BusinessException(`workspace.delivery.${code.toLowerCase()}`, code, status, details);
}
