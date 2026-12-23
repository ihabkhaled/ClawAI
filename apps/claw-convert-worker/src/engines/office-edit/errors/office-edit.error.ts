import type { FileErrorCode, FileErrorParams } from '@claw/shared-types';

import type { EditReason } from '../enums/office-edit.enum';

/** An expected failure; the engine turns it into the job result. */
export class OfficeEditError extends Error {
  readonly params: FileErrorParams;

  constructor(
    readonly code: FileErrorCode,
    reason: EditReason | null,
    extra: FileErrorParams = {},
  ) {
    super(code);
    this.params = reason === null ? extra : { ...extra, reason };
  }
}
