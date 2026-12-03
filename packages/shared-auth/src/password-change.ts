import { PasswordChangeRequiredException } from './password-change-required.exception';
import { PASSWORD_CHANGE_REQUIRED_CODE } from './password-change.constants';
import { isPasswordChangeRequiredForUser } from './session-revocation';

/** For a guard that admits its own credential (device token, session key, runner token). */
export async function assertNoPendingPasswordChange(userId: string): Promise<void> {
  if (await isPasswordChangeRequiredForUser(userId)) {
    throw new PasswordChangeRequiredException();
  }
}

/**
 * The code of this one refusal, for an exception filter that does not copy `code` from a plain
 * HttpException. Undefined for every other body, so no other refusal changes.
 */
export function pickPasswordChangeRefusalCode(
  response: Record<string, unknown>,
): string | undefined {
  return response['code'] === PASSWORD_CHANGE_REQUIRED_CODE
    ? PASSWORD_CHANGE_REQUIRED_CODE
    : undefined;
}
