/**
 * The signal codes auth-service stores about an account (ADR-233). The first three can suspend an
 * account; the next two are evidence for an administrator and never do.
 * ATTACK_BLOCK names a suspension the security watchdog caused.
 */
export enum AbuseSignalCode {
  RATE_LIMIT_TRIPPED = 'RATE_LIMIT_TRIPPED',
  FORBIDDEN_PROBE = 'FORBIDDEN_PROBE',
  SSRF_REFUSED = 'SSRF_REFUSED',
  TOKEN_REUSE = 'TOKEN_REUSE',
  BANNED_DEVICE_SIGNIN = 'BANNED_DEVICE_SIGNIN',
  ATTACK_BLOCK = 'ATTACK_BLOCK',
}
