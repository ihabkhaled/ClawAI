import { PROVIDER_REQUEST_FAILED_MESSAGE_KEY } from '../constants/provider-credit.constants';

/**
 * The translation key a stored failure keeps: the error's own, else the general one when its text was replaced, so
 * the reply reads in the user's language after a reload.
 */
export function storedErrorKey(
  ownKey: string | undefined,
  rawMessage: string,
  shownMessage: string,
): string | undefined {
  return ownKey ?? (shownMessage === rawMessage ? undefined : PROVIDER_REQUEST_FAILED_MESSAGE_KEY);
}
