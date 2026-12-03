/** file-service's service-token route that runs the whole upload security pipeline and stores nothing. */
export const FILE_SCAN_PATH = '/api/v1/internal/files/scan';
/** ClamAV on a 15 MiB file plus the base64 hop; longer than this reads as "unavailable", never as clean. */
export const FILE_SCAN_TIMEOUT_MS = 60_000;
/** The route's own ceiling on decoded bytes; a bigger payload is refused here, without a call. */
// Equal to file-service's SCAN_ONLY_MAX_DECODED_BYTES (tools/__tests__/upload-scan-cap-agree.test.mjs).
export const FILE_SCAN_MAX_BYTES = 15_000_000;
export const FILE_SCAN_OK_STATUS = 200;
export const FILE_SCAN_REJECTED_STATUS = 422;
/** file-service's answer to a body over its cap: permanent, so a refusal, not 'no verdict'. */
export const FILE_SCAN_TOO_LARGE_STATUS = 413;
export const FILE_SCAN_FILENAME_MAX = 255;
export const FILE_SCAN_MIME_TYPE_MAX = 127;
export const FILE_SCAN_FALLBACK_MIME_TYPE = 'application/octet-stream';
/**
 * A media type the relays may put in a header or a multipart part: `type/subtype` of token characters, then
 * optional `; name=token` or `; name="quoted"` parameters (checked one by one), no control character anywhere.
 * Anything else is refused: a type with a line break would add a header or a part to what is sent to Microsoft
 * or Google.
 */
export const MEDIA_ESSENCE_PATTERN = /^[\w!#$&^.+-]+\/[\w!#$&^.+-]+$/;
export const MEDIA_PARAMETER_PATTERN = /^[\w!#$&^.+-]+=(?:"[^"\\\r\n]*"|[\w!#$&^.+-]+)$/;
/** Matches every ASCII control character, including CR, LF, NUL and tab. */
// eslint-disable-next-line no-control-regex
export const CONTROL_CHARACTER_PATTERN = /[\u0000-\u001f\u007f]/;
/** Clean upload drafts remembered, and for how long (a draft saved and edited again is not rescanned). */
export const DRAFT_SCAN_CACHE_MAX_ENTRIES = 200;
export const DRAFT_SCAN_CACHE_TTL_MS = 5 * 60_000;
