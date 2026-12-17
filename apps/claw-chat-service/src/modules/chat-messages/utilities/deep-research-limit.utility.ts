import { HttpStatus } from '@nestjs/common';

import { BusinessException } from '../../../common/errors';

/** The user's token window or credit ran out: a 402 or 429 the chokepoint raises. Not a model failure. */
export function isLimitRefusal(error: unknown): boolean {
  return (
    error instanceof BusinessException &&
    (error.getStatus() === Number(HttpStatus.TOO_MANY_REQUESTS) ||
      error.getStatus() === Number(HttpStatus.PAYMENT_REQUIRED))
  );
}
