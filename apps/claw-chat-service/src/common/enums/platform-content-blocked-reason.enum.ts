/** Why research-service could not read a public platform page (its wire values). Never shown to a user as-is. */
export enum PlatformContentBlockedReason {
  LOGIN_WALL = 'login-wall',
  CAPTCHA = 'captcha',
  RATE_LIMITED = 'rate-limited',
  FORBIDDEN = 'forbidden',
  JS_ONLY = 'js-only',
  NOT_FOUND = 'not-found',
  UNSUPPORTED = 'unsupported',
  UNAVAILABLE = 'unavailable',
  SCAN_REFUSED = 'scan-refused',
}
