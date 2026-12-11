/** One re-cut of a clip the owner asked for. */
export enum HighlightClipEditStatus {
  QUEUED = 'QUEUED',
  RENDERING = 'RENDERING',
  READY = 'READY',
  FAILED = 'FAILED',
}
