import { HttpStatus } from '@nestjs/common';

import { DEEP_JOB_BUSY_REFUSALS } from '../constants/deep-research.constants';
import { DeepJobRefusal } from '../enums/deep-job-refusal.enum';

/** "Come back later" is 429, an unreadable plan 503, everything else 403. */
export function refusalStatusOf(reason: DeepJobRefusal): HttpStatus {
  if (reason === DeepJobRefusal.PLAN_UNREADABLE) {
    return HttpStatus.SERVICE_UNAVAILABLE;
  }
  return DEEP_JOB_BUSY_REFUSALS.has(reason) ? HttpStatus.TOO_MANY_REQUESTS : HttpStatus.FORBIDDEN;
}
