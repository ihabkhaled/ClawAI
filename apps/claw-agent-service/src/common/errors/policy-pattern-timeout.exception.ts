import { HttpStatus } from '@nestjs/common';

import {
  PATTERN_REQUEST_BUDGET_MS,
  PATTERN_RUN_TIMEOUT_MS,
} from '../constants/policy-regex.constants';
import { PolicyCheckRefusedException } from './policy-check-refused.exception';

/** A pattern passed its own time limit, or the request has no pattern time left. */
export class PolicyPatternTimeoutException extends PolicyCheckRefusedException {
  constructor() {
    super(
      'agent.policy.check_timed_out',
      'POLICY_CHECK_TIMED_OUT',
      HttpStatus.UNPROCESSABLE_ENTITY,
      {
        perRunMs: PATTERN_RUN_TIMEOUT_MS,
        perRequestMs: PATTERN_REQUEST_BUDGET_MS,
      },
    );
  }
}
