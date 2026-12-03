/** Which file-service scan a recording takes, by its size. */
export enum LiveScanRoute {
  /** Up to 15,000,000 bytes: the base64 JSON route (the whole pipeline over one buffer). */
  JSON = 'JSON',
  /** Above that, up to file-service's stream cap: piped to ClamAV as it is sent. */
  STREAM = 'STREAM',
  /** Above the stream cap: refused, never skipped. */
  TOO_LARGE = 'TOO_LARGE',
}
