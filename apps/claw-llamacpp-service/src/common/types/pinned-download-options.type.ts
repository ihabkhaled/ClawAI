export interface PinnedDownloadOptions {
  allowedHosts: readonly string[];
  maxRedirects: number;
  maxBytes: number;
  headersTimeoutMs: number;
  bodyTimeoutMs: number;
}
