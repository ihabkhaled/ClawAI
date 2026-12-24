import { type HttpStatus } from '@nestjs/common';
import { BusinessException } from './business.exception';

/**
 * A file the security pipeline refused (422) or could not check (503), carrying WHICH checks said so as
 * stable machine codes (`reasonCodes`, ADR-262). The message stays the human text; a client reads the
 * codes, never the sentence. A code is a check or reason name (`magic_bytes`, `dangerous_extension`,
 * `antivirus_scan`, `antivirus_unavailable`), never a signature name, a file name or file content.
 * `scannerNeverReached`: our scanner was away and never got a byte of the file, so the file cannot be the cause.
 */
export class FileSecurityRefusalException extends BusinessException {
  constructor(
    message: string,
    code: string,
    status: HttpStatus,
    readonly reasonCodes: readonly string[],
    readonly scannerNeverReached = false,
  ) {
    super(message, code, status);
  }
}
