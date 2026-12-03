/** What file-service said about one input. UNAVAILABLE is "no verdict": never a pass. */
export enum FileScanVerdict {
  CLEAN = 'CLEAN',
  REJECTED = 'REJECTED',
  UNAVAILABLE = 'UNAVAILABLE',
}
