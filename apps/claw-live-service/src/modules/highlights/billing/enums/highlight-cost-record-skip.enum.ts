/** Why a cost row is never sent to auth-service (stored in `platform_record_skip`). */
export enum HighlightCostRecordSkip {
  /** The job's credit debits paid this whole cost: it would count twice. */
  PAID_BY_CREDIT = 'PAID_BY_CREDIT',
  /** The job or the reply failed through our own fault. */
  OUR_FAULT = 'OUR_FAULT',
  /** A successful platform pick: the token meter already recorded it in auth. */
  SUCCESSFUL_PICK = 'SUCCESSFUL_PICK',
  /** Nothing final is known. Never sent as 0. */
  COST_UNKNOWN = 'COST_UNKNOWN',
  /** The call cost nothing. */
  NO_COST = 'NO_COST',
  /** The job's account is gone or never existed in this database. */
  NO_USER = 'NO_USER',
}
