/** Why a platform page could not be read. Public pages only: none of these is ever worked around. */
export enum PlatformContentBlockedReason {
  LOGIN_WALL = 'login-wall',
  CAPTCHA = 'captcha',
  RATE_LIMITED = 'rate-limited',
  FORBIDDEN = 'forbidden',
  JS_ONLY = 'js-only',
  NOT_FOUND = 'not-found',
  UNSUPPORTED = 'unsupported',
  /** The platform did not answer in time or the network failed. */
  UNAVAILABLE = 'unavailable',
  /** The scanner refused the bytes, or could not give a verdict (rule 73: no verdict is a refusal). */
  SCAN_REFUSED = 'scan-refused',
}
