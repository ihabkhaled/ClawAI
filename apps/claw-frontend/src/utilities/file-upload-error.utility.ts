import {
  FILE_SECURITY_ANTIVIRUS_PREFIX,
  FILE_SECURITY_ANTIVIRUS_REASON_CODE,
  FILE_SECURITY_SCAN_INCOMPLETE_REASONS,
  FILE_SECURITY_SCANNER_DOWN_REASON_CODES,
  FILE_SECURITY_UNSUPPORTED_MARKERS,
  FILE_SECURITY_UNSUPPORTED_REASON_CODES,
  FILE_UPLOAD_CHUNKED_KEYS,
  FILE_UPLOAD_ERROR_TEXT_CODE_PATTERN,
  FILE_UPLOAD_GENERIC_FAILED_KEY,
  FILE_UPLOAD_REFUSAL_KEYS,
  FILE_UPLOAD_SCANNER_UNAVAILABLE_KEY,
} from '@/constants/file-upload-error.constants';
import { ApiErrorCode } from '@/enums';
import type { TranslateFunction } from '@/types';

/** Whether the refusal text says the scanner gave no verdict (an older or mixed refusal), not that the file is infected. */
function scanIncomplete(message: string): boolean {
  return FILE_SECURITY_SCAN_INCOMPLETE_REASONS.some((reason) =>
    message.includes(`${FILE_SECURITY_ANTIVIRUS_PREFIX}${reason}`),
  );
}

function antivirusKey(message: string): string {
  return scanIncomplete(message)
    ? FILE_UPLOAD_SCANNER_UNAVAILABLE_KEY
    : FILE_UPLOAD_REFUSAL_KEYS.infected;
}

/** The refusal read from the stable codes (ADR-262): infected first, then unsupported type, else rejected. */
function reasonCodesKey(reasonCodes: readonly string[], message: string): string {
  if (reasonCodes.some((code) => FILE_SECURITY_SCANNER_DOWN_REASON_CODES.includes(code))) {
    return FILE_UPLOAD_SCANNER_UNAVAILABLE_KEY;
  }
  if (reasonCodes.includes(FILE_SECURITY_ANTIVIRUS_REASON_CODE)) {
    // The antivirus code is its name only (no signature, no reply), so a scan that gave no verdict
    // is told apart from a real one by the message, as before; the text never reaches the screen.
    return antivirusKey(message);
  }
  return reasonCodes.some((code) => FILE_SECURITY_UNSUPPORTED_REASON_CODES.includes(code))
    ? FILE_UPLOAD_REFUSAL_KEYS.unsupportedType
    : FILE_UPLOAD_REFUSAL_KEYS.rejected;
}

/** The refusal read from an older backend's message text, which has no `reasonCodes`. */
function messageKey(message: string): string {
  if (message.includes(FILE_SECURITY_ANTIVIRUS_PREFIX)) {
    return antivirusKey(message);
  }
  return FILE_SECURITY_UNSUPPORTED_MARKERS.some((marker) => message.includes(marker))
    ? FILE_UPLOAD_REFUSAL_KEYS.unsupportedType
    : FILE_UPLOAD_REFUSAL_KEYS.rejected;
}

/** The string entries of a body's `reasonCodes`, or an empty list when it is missing or not a list. */
function readReasonCodes(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((entry): entry is string => typeof entry === 'string')
    : [];
}

function securityRefusalKey(message: string, reasonCodes: unknown): string {
  const codes = readReasonCodes(reasonCodes);
  return codes.length > 0 ? reasonCodesKey(codes, message) : messageKey(message);
}

/**
 * The i18n key for an upload the file-service refused (infected, scanner unavailable, unsupported,
 * otherwise rejected, or a chunked-upload limit), or null when the error is not one of those and the
 * caller keeps its own text. `reasonCodes` is the primary source of a security refusal; the message text
 * is read only when an older backend sent none.
 */
export function fileUploadErrorKey(error: unknown): string | null {
  if (error === null || typeof error !== 'object' || !('code' in error)) {
    return null;
  }
  const { code, message, reasonCodes } = error as {
    code?: unknown;
    message?: unknown;
    reasonCodes?: unknown;
  };
  switch (code) {
    case ApiErrorCode.ANTIVIRUS_UNAVAILABLE:
      return FILE_UPLOAD_SCANNER_UNAVAILABLE_KEY;
    case ApiErrorCode.INVALID_MIME_TYPE:
      return FILE_UPLOAD_REFUSAL_KEYS.unsupportedType;
    case ApiErrorCode.FILE_SECURITY_CHECK_FAILED:
      return securityRefusalKey(typeof message === 'string' ? message : '', reasonCodes);
    case ApiErrorCode.CHUNKED_UPLOAD_EXCEEDS_DECLARED_SIZE:
      return FILE_UPLOAD_CHUNKED_KEYS.exceedsDeclaredSize;
    case ApiErrorCode.CHUNKED_UPLOAD_TOO_MANY_SESSIONS:
      return FILE_UPLOAD_CHUNKED_KEYS.tooManySessions;
    default:
      return null;
  }
}

/**
 * The same key for a refusal that arrives as text rather than an error object: a failed workspace upload
 * action stores `FILE_SECURITY_CHECK_FAILED: ...` or `ANTIVIRUS_UNAVAILABLE (503): ...` as its `errorMessage`.
 * Only a leading code counts; null for any other text.
 */
export function fileUploadErrorKeyFromText(text: string | null): string | null {
  const code = FILE_UPLOAD_ERROR_TEXT_CODE_PATTERN.exec(text ?? '')?.[1];
  return code === undefined ? null : fileUploadErrorKey({ code, message: text });
}

/**
 * The line to show for an error text: the localized sentence when it starts with an upload code. Any other
 * text is shown as it is, except on an upload surface (`hideUnmappedCode`): a text that starts with a code this
 * app has no sentence for is the server's English, so it reads as the generic upload failure instead.
 */
export function localizeUploadErrorText(
  text: string,
  t: TranslateFunction,
  hideUnmappedCode = false,
): string {
  const key = fileUploadErrorKeyFromText(text);
  if (key !== null) {
    return t(key);
  }
  return hideUnmappedCode && FILE_UPLOAD_ERROR_TEXT_CODE_PATTERN.test(text)
    ? t(FILE_UPLOAD_GENERIC_FAILED_KEY)
    : text;
}
