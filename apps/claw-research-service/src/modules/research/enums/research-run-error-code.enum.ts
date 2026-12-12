/**
 * Why a research run failed, as the runs API says it. Stable: a client switches on it and translates
 * `errorMessageKey`; the stored error text, which may carry a provider's or a driver's own words, is
 * never what identifies the failure.
 */
export enum ResearchRunErrorCode {
  PLAN_ALLOWANCE = 'PLAN_ALLOWANCE',
  PROVIDER_FAILED = 'PROVIDER_FAILED',
  HTTP_ERROR = 'HTTP_ERROR',
  HUMAN_CHECK = 'HUMAN_CHECK',
  ADDRESS_NOT_ALLOWED = 'ADDRESS_NOT_ALLOWED',
  BLOCKED_BY_ROBOTS = 'BLOCKED_BY_ROBOTS',
  TOO_LARGE = 'TOO_LARGE',
  TIMEOUT = 'TIMEOUT',
  UNREACHABLE = 'UNREACHABLE',
  SEARCH_FAILED = 'SEARCH_FAILED',
  UNKNOWN = 'UNKNOWN',
}
