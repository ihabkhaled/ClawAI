/** What the serialized reservation transaction came to. */
export enum HighlightReserveRecordKind {
  RESERVED = 'RESERVED',
  CAP_EXCEEDED = 'CAP_EXCEEDED',
  /** Another reservation with this key is still open. */
  KEY_BUSY = 'KEY_BUSY',
  /** The job is gone, being cancelled or being deleted: the caller must stop. */
  JOB_STOPPED = 'JOB_STOPPED',
}
