/**
 * The sniff and the ClamAV scan of a file a LINK download produced (audit gap G3, ADR-259 amendment). Provided by
 * the upload check module (it holds the scanner client) under HIGHLIGHT_SOURCE_SCAN_PORT and used by ACQUIRE in
 * the isolated worker, between the download and the first ffprobe.
 */
export type HighlightSourceScanPort = {
  /**
   * Returns only for a file whose first bytes are a container a download can be AND that the scanner cleared,
   * with the sha256 of the bytes the scanner saw (the caller compares it with the file it records, so a file
   * swapped after the scan is refused).
   * Throws HighlightError: HIGHLIGHT_UPLOAD_INFECTED, HIGHLIGHT_SOURCE_UNSUPPORTED, HIGHLIGHT_SOURCE_TOO_LARGE,
   * HIGHLIGHT_SOURCE_FAILED (missing or empty), or HIGHLIGHT_UPLOAD_SCAN_UNAVAILABLE when the scanner gave no
   * verdict (retry later, never a pass). An abort of `signal` is rethrown as it is.
   */
  scanDownloaded(
    path: string,
    request: { maxBytes: bigint },
    signal: AbortSignal,
  ): Promise<{ sha256: string }>;
};
