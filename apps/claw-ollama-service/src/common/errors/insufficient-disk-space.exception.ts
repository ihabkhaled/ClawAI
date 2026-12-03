import { HttpStatus } from '@nestjs/common';
import { BusinessException } from './business.exception';

export const INSUFFICIENT_DISK_SPACE_CODE = 'INSUFFICIENT_DISK_SPACE';

// Thrown BEFORE a weight download starts when the volume cannot hold it (ADR-261). Carries
// numbers only: no path, no URL.
export class InsufficientDiskSpaceException extends BusinessException {
  constructor(
    public readonly requiredBytes: number,
    public readonly freeBytes: number,
  ) {
    super(
      `Not enough free disk space for this download: ${String(requiredBytes)} bytes needed (size plus margin), ${String(freeBytes)} bytes free`,
      INSUFFICIENT_DISK_SPACE_CODE,
      HttpStatus.INSUFFICIENT_STORAGE,
    );
  }
}
