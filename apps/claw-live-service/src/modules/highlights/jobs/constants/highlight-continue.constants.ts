import { HighlightErrorCode } from '@claw/shared-types';

import { HighlightStageStatus } from '../../../../generated/prisma';
import { HIGHLIGHT_USER_CAUSED_FAILURE_CODES } from '../../contracts/constants/highlight-monthly-quota.constants';

/** The stage states the engine does not run again (the same list as the runner's). */
export const HIGHLIGHT_PASSED_STAGE_STATUSES: readonly HighlightStageStatus[] = [
  HighlightStageStatus.SUCCEEDED,
  HighlightStageStatus.DEGRADED,
  HighlightStageStatus.SKIPPED,
];

/**
 * Failures that the same job would meet again: the chosen video cannot be used, the file was
 * refused by the scanner or the probe, or the job was poisoned (claimed again and again with no
 * write). Continuing one only burns the worker; the wizard's Retry (a new job) is offered instead.
 */
export const HIGHLIGHT_NOT_CONTINUABLE_FAILURE_CODES: readonly string[] = [
  ...HIGHLIGHT_USER_CAUSED_FAILURE_CODES,
  HighlightErrorCode.HIGHLIGHT_POISON,
  HighlightErrorCode.HIGHLIGHT_UPLOAD_INFECTED,
  HighlightErrorCode.HIGHLIGHT_SOURCE_UNSUPPORTED,
];
