import { MAX_POLICY_INPUT_LENGTH } from '../constants/policy-regex.constants';
import { PolicyInputTooLongException } from '../errors/policy-input-too-long.exception';

/**
 * Called just before a written access-policy pattern runs on `input`. Throws
 * `PolicyInputTooLongException` for text that is too long to check; an empty
 * pattern has nothing to run.
 */
export function assertPolicyInputCheckable(pattern: string, input: string): void {
  if (pattern !== '' && input.length > MAX_POLICY_INPUT_LENGTH) {
    throw new PolicyInputTooLongException(MAX_POLICY_INPUT_LENGTH, input.length);
  }
}
