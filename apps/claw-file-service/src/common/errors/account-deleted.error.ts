import { HttpStatus } from '@nestjs/common';

import { BusinessException } from './business.exception';

/** A write for an account that no longer exists (ADR-266): nothing is stored for it. */
export class AccountDeletedError extends BusinessException {
  constructor() {
    super('This account has been deleted', 'ACCOUNT_DELETED', HttpStatus.GONE);
  }
}
