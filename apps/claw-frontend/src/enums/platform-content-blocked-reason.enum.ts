/** Why a public platform page could not be read (ADR-275). Mirrors chat-service's PlatformContentBlockedReason. */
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
