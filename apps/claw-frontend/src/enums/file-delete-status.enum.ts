/** Where a "delete my files" request in a chat stands. Nothing is deleted before the user confirms. */
export enum FileDeleteStatus {
  NEEDS_CONFIRM = 'NEEDS_CONFIRM',
  DELETED = 'DELETED',
  PARTIAL = 'PARTIAL',
  FAILED = 'FAILED',
  EXPIRED = 'EXPIRED',
  CANCELLED = 'CANCELLED',
}
