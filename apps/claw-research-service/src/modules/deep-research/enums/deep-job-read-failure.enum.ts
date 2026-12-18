/** Why a page was not read. Stored on the source row (`failureCode`); never a URL, a status text or page content. */
export enum DeepJobReadFailure {
  ROBOTS = 'ROBOTS',
  DOMAIN_BLOCKED = 'DOMAIN_BLOCKED',
  TIMEOUT = 'TIMEOUT',
  HTTP_ERROR = 'HTTP_ERROR',
  THIN = 'THIN',
  NOT_READABLE = 'NOT_READABLE',
  ALLOWANCE = 'ALLOWANCE',
  /** Not opened: the job's money cap was reached first (ADR-311). Counted as blocked, never as an attempt. */
  MONEY_CAP = 'MONEY_CAP',
  OTHER = 'OTHER',
}
