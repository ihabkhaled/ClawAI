import { HttpStatus } from '@nestjs/common';
import { BusinessException } from '../../../common/errors';

/** True for the 402 the chokepoint raises when credit runs out. */
export function isPaygRefusal(error: unknown): boolean {
  return error instanceof BusinessException && error.getStatus() === HttpStatus.PAYMENT_REQUIRED;
}
