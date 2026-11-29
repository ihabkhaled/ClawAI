import { HttpStatus } from '@nestjs/common';

import { PolicyCheckRefusedException } from './policy-check-refused.exception';

/**
 * Text longer than a user- or administrator-written pattern may run on. It is a
 * refusal, never a "did not match": answering that would let a long command or
 * long content walk past a DENY rule. Nothing is truncated. Callers must not
 * catch it together with "this pattern is invalid".
 */
export class PolicyInputTooLongException extends PolicyCheckRefusedException {
  constructor(maxLength: number, length: number) {
    super('agent.policy.input_too_long', 'POLICY_INPUT_TOO_LONG', HttpStatus.PAYLOAD_TOO_LARGE, {
      maxLength,
      length,
    });
  }
}
