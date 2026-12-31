/** The line under "check your email": it claims the email was sent only when it was. */
export function resolveCheckEmailSubtitleKey(
  hasAddress: boolean,
  isDeliveryFailed: boolean,
): string {
  if (isDeliveryFailed) {
    return hasAddress
      ? 'auth.checkEmailSubtitleNotSent'
      : 'auth.checkEmailSubtitleNotSentNoAddress';
  }
  return hasAddress ? 'auth.checkEmailSubtitle' : 'auth.checkEmailSubtitleNoAddress';
}
