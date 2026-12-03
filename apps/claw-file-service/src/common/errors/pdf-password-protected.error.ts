import { HttpStatus } from '@nestjs/common';

import { BusinessException } from './business.exception';

/**
 * The PDF opens only with a password and `POST /files/extract-text` takes none. 422: the request was
 * understood, the caller's file is what cannot be read, and sending it again will not help.
 */
export class PdfPasswordProtectedError extends BusinessException {
  constructor() {
    super(
      'This PDF is protected by a password. Remove the password and try again.',
      'PDF_PASSWORD_PROTECTED',
      HttpStatus.UNPROCESSABLE_ENTITY,
    );
  }
}
