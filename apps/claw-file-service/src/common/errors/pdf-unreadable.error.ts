import { HttpStatus } from '@nestjs/common';

import { BusinessException } from './business.exception';

/** The PDF is damaged. 422: the caller's file cannot be read, and sending it again will not help. */
export class PdfUnreadableError extends BusinessException {
  constructor() {
    super(
      'This PDF could not be read. The file may be damaged.',
      'PDF_UNREADABLE',
      HttpStatus.UNPROCESSABLE_ENTITY,
    );
  }
}
