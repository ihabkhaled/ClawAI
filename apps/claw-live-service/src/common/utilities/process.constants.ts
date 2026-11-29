/** How much of a child's stderr is kept for diagnostics. */
export const PROCESS_STDERR_TAIL_BYTES = 2048;
/** Longest stderr line handed to `onStderrLine`; the rest of a longer line is dropped. */
export const PROCESS_STDERR_LINE_MAX_CHARS = 4096;
/**
 * How long a killed child may take to close its pipes before the run is settled anyway (a
 * grandchild that left the process group can hold them open).
 */
export const PROCESS_KILL_WAIT_MS = 5000;
/** Either one ends a stderr line: ffmpeg and yt-dlp redraw progress with a bare `\r`. */
export const PROCESS_LINE_BREAK_PATTERN = /[\n\r]/u;

/**
 * The ONLY environment variables a child tool (ffmpeg, ffprobe, yt-dlp) inherits. They parse untrusted media and web
 * pages: an exploited parser must find no service secret (database URL, JWT or inter-service tokens, API keys).
 * `NO_PROXY` / `no_proxy` are never here: a tool skips the egress proxy for every host they name.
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
  'http_proxy',
  'https_proxy',
];
