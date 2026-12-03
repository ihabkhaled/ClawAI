/** file-service's service-token route that runs the whole upload security pipeline and stores nothing. */
export const FILE_SCAN_PATH = '/api/v1/internal/files/scan';
/** ClamAV on a 5 MiB archive plus the base64 hop; longer than this reads as "unavailable", never as clean. */
export const FILE_SCAN_TIMEOUT_MS = 60_000;
export const FILE_SCAN_OK_STATUS = 200;
export const FILE_SCAN_REJECTED_STATUS = 422;
/** Too large to scan: a verdict on the bytes, not an outage. */
export const FILE_SCAN_TOO_LARGE_STATUS = 413;
/** The neutral names the bytes are scanned under: a user's own file name is never sent or logged. */
export const FILE_SCAN_ARCHIVE_NAMES = {
  zip: 'plugin-archive.zip',
  tgz: 'plugin-archive.tgz',
  unknown: 'plugin-archive.bin',
} as const;
export const FILE_SCAN_ARCHIVE_MIMES = {
  zip: 'application/zip',
  tgz: 'application/gzip',
  unknown: 'application/octet-stream',
} as const;
export const FILE_SCAN_SOURCE_FILE_NAME = 'plugin-file.txt';
export const FILE_SCAN_SOURCE_FILE_MIME = 'text/plain';
/** How many fetched GitHub files are scanned at once (the download uses the same width). */
export const FILE_SCAN_CONCURRENCY = 4;
/** How many clean verdicts are remembered, and for how long (a retried or repeated source is not rescanned). */
export const FILE_SCAN_CACHE_MAX_ENTRIES = 500;
export const FILE_SCAN_CACHE_TTL_MS = 5 * 60_000;
