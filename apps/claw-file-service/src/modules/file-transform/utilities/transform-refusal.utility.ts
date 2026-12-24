import type { FileErrorCode, FileErrorParams } from '@claw/shared-types';

import type { TransformRefusal } from '../types/file-transform.types';

export function refuse(errorCode: FileErrorCode, errorParams?: FileErrorParams): TransformRefusal {
  return { ok: false, errorCode, ...(errorParams === undefined ? {} : { errorParams }) };
}
