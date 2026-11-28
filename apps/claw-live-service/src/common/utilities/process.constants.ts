/** How much of a child's stderr is kept for diagnostics. */
export const PROCESS_STDERR_TAIL_BYTES = 2048;

/**
 * The ONLY environment variables a child tool (ffmpeg, ffprobe, yt-dlp) inherits. They parse untrusted media and web
 * pages: an exploited parser must find no service secret (database URL, JWT or inter-service tokens, API keys).
 */
export const CHILD_PROCESS_ENV_ALLOWLIST: ReadonlyArray<string> = [
  'PATH',
  'HOME',
  'LANG',
  'LC_ALL',
  'LC_CTYPE',
  'TMPDIR',
  'TMP',
  'TEMP',
  'SYSTEMROOT',
  'SSL_CERT_FILE',
  'SSL_CERT_DIR',
  'HTTP_PROXY',
  'HTTPS_PROXY',
  'NO_PROXY',
  'http_proxy',
  'https_proxy',
  'no_proxy',
];
