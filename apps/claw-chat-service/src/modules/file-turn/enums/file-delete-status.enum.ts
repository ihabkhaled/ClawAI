/** `metadata.fileDelete.status`: what the delete card shows. */
export enum FileDeleteStatus {
  NEEDS_CONFIRM = 'NEEDS_CONFIRM',
  DELETED = 'DELETED',
  PARTIAL = 'PARTIAL',
  FAILED = 'FAILED',
  EXPIRED = 'EXPIRED',
  CANCELLED = 'CANCELLED',
}
