/**
 * A refused file upload, read from the CODE and the stable `reasonCodes` the file-service puts next to it
 * in a `FILE_SECURITY_CHECK_FAILED` (422) body (ADR-262), never shown as the backend's English: the
 * sentence can carry a virus signature name or the allowed-types list. An older backend sends no
 * `reasonCodes`; the same check names are then read out of the message text. A scanner that could not
 * answer is "try again", not a verdict on the file. These names are the wire contract of
 * `file-security.manager.ts` and `security-verdict.utility.ts`.
 */
export const FILE_UPLOAD_SCANNER_UNAVAILABLE_KEY = 'files.antivirusUnavailable';

export const FILE_UPLOAD_REFUSAL_KEYS = {
  infected: 'mediaUi.uploadRefusal.infected',
  unsupportedType: 'mediaUi.uploadRefusal.unsupportedType',
  rejected: 'mediaUi.uploadRefusal.rejected',
} as const;

export const FILE_UPLOAD_REJECTED_KEY = FILE_UPLOAD_REFUSAL_KEYS.rejected;

/** The sentence for an upload that failed with a code this app has no sentence for: never the server's English. */
export const FILE_UPLOAD_GENERIC_FAILED_KEY = 'files.fileUploadFailed';

/** The chunked-upload refusals of file-service (413 and 429); each has its own translated sentence. */
export const FILE_UPLOAD_CHUNKED_KEYS = {
  exceedsDeclaredSize: 'mediaUi.uploadRefusal.chunkedExceedsDeclaredSize',
  tooManySessions: 'mediaUi.uploadRefusal.chunkedTooManySessions',
} as const;

/** The antivirus check's name as a reason code; it never carries the signature or the scanner's reply. */
export const FILE_SECURITY_ANTIVIRUS_REASON_CODE = 'antivirus_scan';

/**
 * The reason codes of a scanner that gave no verdict: `antivirus_unavailable` (a 503, or a scanner that did
 * not answer) and `antivirus_unexpected_response` (a reply that was neither OK nor FOUND). Retry, no verdict.
 */
export const FILE_SECURITY_SCANNER_DOWN_REASON_CODES: readonly string[] = [
  'antivirus_unavailable',
  'antivirus_unexpected_response',
];

/** Reason codes that mean the file's type is not one we accept. */
export const FILE_SECURITY_UNSUPPORTED_REASON_CODES: readonly string[] = [
  'magic_bytes',
  'dangerous_extension',
  'double_extension_attack',
];

/** The antivirus check's own entry in the refusal text: `antivirus_scan: <signature or reason>`. */
export const FILE_SECURITY_ANTIVIRUS_PREFIX = 'antivirus_scan: ';

/** Antivirus reasons that mean the scan did not complete (retry), not that the file is infected. */
export const FILE_SECURITY_SCAN_INCOMPLETE_REASONS: readonly string[] = [
  'antivirus_unavailable',
  'unexpected_response',
];

/** Check names and reasons in an older backend's message text that mean the file's type is not one we accept. */
export const FILE_SECURITY_UNSUPPORTED_MARKERS: readonly string[] = [
  'magic_bytes:',
  'dangerous_extension',
  'double_extension_attack',
];

/** The code a failed workspace upload action starts its `errorMessage` with: `CODE: sentence` or `CODE (503): sentence`. */
export const FILE_UPLOAD_ERROR_TEXT_CODE_PATTERN = /^([A-Z][A-Z_]+)(?:\s|:|$)/u;
