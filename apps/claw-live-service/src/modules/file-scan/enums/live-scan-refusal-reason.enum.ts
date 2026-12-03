/** Why Live refused bytes before a parser, a disk or a queue saw them. */
export enum LiveScanRefusalReason {
  /** Empty, or its first bytes are not a container Live reads. */
  UNSUPPORTED = 'UNSUPPORTED',
  /** Above what the scan can take (15 MiB): refused, never skipped. */
  TOO_LARGE = 'TOO_LARGE',
  /** The scan or the content check said no (infected, or not what it claims). */
  REJECTED = 'REJECTED',
  /** The scan gave no verdict (down, slow, an error): fail closed, retry later. */
  UNAVAILABLE = 'UNAVAILABLE',
}
