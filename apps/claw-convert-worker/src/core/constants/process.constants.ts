/** What a tool process may inherit. Nothing else: no configuration, no secrets. */
export const TOOL_ENV_ALLOWLIST: readonly string[] = [
  'PATH',
  'SystemRoot',
  'TESSDATA_PREFIX',
  'FONTCONFIG_PATH',
];
export const TOOL_LOCALE = 'C.UTF-8';
// invariant(security): tesseract would start one OpenMP thread per core of the host
export const TOOL_OPENMP_THREADS = '1';
// invariant(security): enough of stderr for a diagnosis, never enough to fill memory
export const DEFAULT_STDERR_BYTES = 8192;
// invariant(security): default cap on a tool's stdout when the caller names none
export const DEFAULT_STDOUT_BYTES = 8 * 1024 * 1024;
// invariant(security): a decoder needs a handful of files, never thousands
export const TOOL_MAX_OPEN_FILES = 256;
// invariant(math): CPU seconds are summed over threads, so the backstop allows four busy cores
export const TOOL_CPU_FACTOR = 4;
// invariant(unit): milliseconds in one second
export const MS_PER_SECOND = 1000;
