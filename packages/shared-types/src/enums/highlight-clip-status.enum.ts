/** State of one highlight clip. */
export enum HighlightClipStatus {
  PENDING = 'PENDING',
  RENDERING = 'RENDERING',
  READY = 'READY',
  FAILED = 'FAILED',
  EXPIRED = 'EXPIRED',
  DELETED = 'DELETED',
}
