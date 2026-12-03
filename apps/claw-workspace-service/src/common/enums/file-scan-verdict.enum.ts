/** What file-service's internal scan route said about a set of bytes. Anything but CLEAN means "do not relay them". */
export enum FileScanVerdict {
  CLEAN = 'CLEAN',
  /** Infected, blocked by a content check, malformed or too large to scan: a verdict on the bytes. */
  REJECTED = 'REJECTED',
  /** No verdict at all (scanner down, file-service unreachable, an unreadable answer): retryable, still refused. */
  UNAVAILABLE = 'UNAVAILABLE',
}
