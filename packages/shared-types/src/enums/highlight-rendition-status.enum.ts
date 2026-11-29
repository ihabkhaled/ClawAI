/** State of one rendered file of a clip. */
export enum HighlightRenditionStatus {
  PENDING = 'PENDING',
  RENDERING = 'RENDERING',
  READY = 'READY',
  FAILED = 'FAILED',
  CANCELLED = 'CANCELLED',
  EXPIRED = 'EXPIRED',
  DELETED = 'DELETED',
}
