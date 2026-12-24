/** How the refund of the model tokens of a failed file try stands on its slot (ADR-319). Stored as text. */
export enum FileTryRefundState {
  /** Owed and not yet done: the sweeper finishes it. */
  PENDING = 'PENDING',
  DONE = 'DONE',
  /** Withheld by `auth.fileTryRefundsPerHour`. */
  CAPPED = 'CAPPED',
  /** The user got a file, or the end was not our fault. */
  NOT_OWED = 'NOT_OWED',
}
