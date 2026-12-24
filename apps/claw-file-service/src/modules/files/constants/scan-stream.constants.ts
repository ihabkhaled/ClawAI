// ADR-262 addendum (2026-12-03) — `POST /api/v1/internal/files/scan-stream`: a recording too big for the base64
// scan route (15 MB) is piped to clamd as it arrives. Declaration ownership: rules/12. The clamd side of the
// numbers (deadline, idle, frame) lives in `common/constants/clamav.constants.ts`.

import { STORE_GENERATED_VIDEO_STREAM_ROUTE_PATH } from './generated-video-stream.constants';

/** The route, with the global prefix: the body parsers in `main.ts` leave this path's body alone. */
export const SCAN_STREAM_ROUTE_PATH = '/api/v1/internal/files/scan-stream';

/** Routes whose body is raw bytes streamed to a scanner, never parsed and never held whole. */
export const STREAM_ROUTE_PATHS: readonly string[] = [
  SCAN_STREAM_ROUTE_PATH,
  STORE_GENERATED_VIDEO_STREAM_ROUTE_PATH,
];

/**
 * The most a stream scan accepts, in bytes. Live Intelligence downloads reach about 1.5 GB. Below libclamav's
 * measured limit of 2,147,483,645 bytes (ADR-259): a file over that is "Limits.Exceeded", never scanned.
 */
export const SCAN_STREAM_MAX_BYTES = 1_600_000_000;

/**
 * Stream scans running at once in one process. A third answers 503 `SCAN_BUSY` and is never queued: each holds a
 * clamd connection, and clamd spools the whole body to its own disk.
 */
export const SCAN_STREAM_MAX_CONCURRENT = 2;

/** `Retry-After` of a `SCAN_BUSY` answer, in seconds. */
export const SCAN_STREAM_RETRY_AFTER_SECONDS = 15;

/** How much of the start of the body the container (magic byte) check reads. */
export const SCAN_STREAM_HEAD_BYTES = 8_192;

/** Request headers. The declared size must equal `Content-Length`. */
export const SCAN_STREAM_SIZE_HEADER = 'x-scan-size';
export const SCAN_STREAM_MEDIA_CLASS_HEADER = 'x-scan-media-class';
export const SCAN_STREAM_CONTENT_TYPE = 'application/octet-stream';

/** Error codes of the route (the refusals of the checks themselves are the upload's own codes). */
export const SCAN_STREAM_INVALID_REQUEST_ERROR_CODE = 'SCAN_STREAM_INVALID_REQUEST';
export const SCAN_STREAM_SIZE_MISMATCH_ERROR_CODE = 'SCAN_STREAM_SIZE_MISMATCH';
export const SCAN_PAYLOAD_TOO_LARGE_ERROR_CODE = 'SCAN_PAYLOAD_TOO_LARGE';
export const SCAN_BUSY_ERROR_CODE = 'SCAN_BUSY';

/** Check names of the stream pipeline (the same names the reason codes of the other routes use). */
export const MEDIA_ARCHIVE_REFUSED_REASON = 'archive_not_allowed';

/** A size or length header: whole decimal digits only, at most 15 (a safe integer, no float surprises). */
export const SCAN_STREAM_WHOLE_NUMBER = /^\d{1,15}$/;
