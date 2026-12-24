import { FileErrorCode } from '@claw/shared-types';

import { ProjectReason } from '../enums/project.enum';

export const PROJECT_REASON_ERROR_CODE: Readonly<Record<ProjectReason, FileErrorCode>> = {
  [ProjectReason.INCOMPLETE]: FileErrorCode.VERIFY_FAILED,
  [ProjectReason.TOO_LARGE]: FileErrorCode.LIMIT_EXCEEDED,
  [ProjectReason.UNSAFE_PATH]: FileErrorCode.REFUSED_UNSAFE,
  [ProjectReason.VERIFY_FAILED]: FileErrorCode.VERIFY_FAILED,
  [ProjectReason.UNSUPPORTED_DELIVERABLE]: FileErrorCode.UNSUPPORTED_FORMAT,
  [ProjectReason.REFUSED_UNSAFE]: FileErrorCode.REFUSED_UNSAFE,
  [ProjectReason.SOURCE_CORRUPT]: FileErrorCode.SOURCE_CORRUPT,
  [ProjectReason.MANIFEST_INVALID]: FileErrorCode.CONVERSION_FAILED,
  [ProjectReason.DISABLED]: FileErrorCode.ENGINE_UNAVAILABLE,
  [ProjectReason.TIMEOUT]: FileErrorCode.TIMEOUT,
  [ProjectReason.CRASHED]: FileErrorCode.CONVERSION_FAILED,
};
