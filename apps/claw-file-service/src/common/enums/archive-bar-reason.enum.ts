/** Why an account may not work on its archives right now. */
export enum ArchiveBarReason {
  FILES_NOT_ALLOWED = 'FILES_NOT_ALLOWED',
  /** Auth-service could not say, so the answer is no. */
  PERMISSIONS_UNREAD = 'PERMISSIONS_UNREAD',
}
