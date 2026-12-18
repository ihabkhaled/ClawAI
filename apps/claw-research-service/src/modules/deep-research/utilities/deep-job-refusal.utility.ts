import { HttpStatus } from '@nestjs/common';

import { DEEP_JOB_BUSY_REFUSALS } from '../constants/deep-research.constants';
import { DeepJobRefusal } from '../enums/deep-job-refusal.enum';

/** "Come back later" is 429, no credit or limit 402, an unreadable plan 503, a budget out of range 400, everything else 403. */
export function refusalStatusOf(reason: DeepJobRefusal): HttpStatus {
  if (reason === DeepJobRefusal.PLAN_UNREADABLE) {
    return HttpStatus.SERVICE_UNAVAILABLE;
  }
  if (reason === DeepJobRefusal.BUDGET_OUT_OF_RANGE) {
    return HttpStatus.BAD_REQUEST;
  }
  if (reason === DeepJobRefusal.NO_CREDIT_OR_LIMIT) {
    return HttpStatus.PAYMENT_REQUIRED;
  }
  return DEEP_JOB_BUSY_REFUSALS.has(reason) ? HttpStatus.TOO_MANY_REQUESTS : HttpStatus.FORBIDDEN;
}
