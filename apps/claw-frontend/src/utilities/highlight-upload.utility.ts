import { HighlightErrorCode } from '@claw/shared-types';

import {
  HIGHLIGHT_UPLOAD_BYTES_PER_KB,
  HIGHLIGHT_UPLOAD_BYTES_PER_MB,
  HIGHLIGHT_UPLOAD_ERROR_KEYS,
  HIGHLIGHT_UPLOAD_EXTENSIONS,
  HIGHLIGHT_UPLOAD_POLL_MAX,
  HIGHLIGHT_UPLOAD_POLLS_PER_WINDOW,
  HIGHLIGHT_UPLOAD_SCAN_WINDOW_BYTES,
  HIGHLIGHT_UPLOAD_SCAN_WINDOW_STEP_BYTES,
  HIGHLIGHT_UPLOAD_SESSION_KEY,
  HIGHLIGHT_UPLOAD_SINGLE_SCAN_MAX_BYTES,
} from '@/constants/highlight-upload.constants';
import type { TranslateFunction } from '@/types';
import { formatBytes } from '@/utilities/format-bytes.utility';
import {
  highlightErrorCodeOf,
  highlightRequestErrorMessage,
} from '@/utilities/highlight-format.utility';

/** `mp4` from `Holiday.MP4`; null when the name has no extension this feature takes. */
export function highlightUploadExtension(fileName: string): string | null {
  const dot = fileName.lastIndexOf('.');
  if (dot < 0 || dot === fileName.length - 1) {
    return null;
  }
  const extension = fileName.slice(dot + 1).toLowerCase();
  return HIGHLIGHT_UPLOAD_EXTENSIONS.includes(extension) ? extension : null;
}

/**
 * How many one-second polls the browser waits for the safety check of a file this size. A file above
 * the scanner's own limit is scanned in windows (ADR-272), each of which may take twenty minutes. Always
 * bounded.
 */
export function highlightUploadPollMax(sizeBytes: number): number {
  if (sizeBytes <= HIGHLIGHT_UPLOAD_SINGLE_SCAN_MAX_BYTES) {
    return HIGHLIGHT_UPLOAD_POLL_MAX;
  }
  const later = Math.ceil(
    (sizeBytes - HIGHLIGHT_UPLOAD_SCAN_WINDOW_BYTES) / HIGHLIGHT_UPLOAD_SCAN_WINDOW_STEP_BYTES,
  );
  return HIGHLIGHT_UPLOAD_POLL_MAX + later * HIGHLIGHT_UPLOAD_POLLS_PER_WINDOW;
}

/** The size as people read it: `1.5 GB`, `320 MB`, `48 KB`. */
export function formatHighlightUploadBytes(bytes: number): string {
  if (bytes >= HIGHLIGHT_UPLOAD_BYTES_PER_MB) {
    return formatBytes(bytes);
  }
  return `${String(Math.max(1, Math.round(bytes / HIGHLIGHT_UPLOAD_BYTES_PER_KB)))} KB`;
}

/** A refusal code as a sentence about a FILE; any other code uses the ordinary Highlight map. */
export function highlightUploadErrorMessage(
  code: string | null,
  t: TranslateFunction,
  maxSeconds: number | null,
): string {
  const key = code === null ? undefined : HIGHLIGHT_UPLOAD_ERROR_KEYS[code];
  if (key !== undefined) {
    return t(key, { minutes: Math.floor((maxSeconds ?? 0) / 60) });
  }
  if (code === null) {
    return t('highlights.upload.errors.connection');
  }
  return highlightRequestErrorMessage({ code }, t, 'highlights.upload.errors.failed');
}

/** The message of a failed call: a network error has no code and means the connection dropped. */
export function highlightUploadErrorFromCall(
  error: unknown,
  t: TranslateFunction,
  maxSeconds: number | null,
): string {
  return highlightUploadErrorMessage(highlightErrorCodeOf(error), t, maxSeconds);
}

/** A code that ends the upload for good: the file will never pass, so a retry is pointless. */
export function isHighlightUploadRefusal(code: string | null): boolean {
  return (
    code === HighlightErrorCode.HIGHLIGHT_SOURCE_UNSUPPORTED ||
    code === HighlightErrorCode.HIGHLIGHT_SOURCE_NO_VIDEO ||
    code === HighlightErrorCode.HIGHLIGHT_SOURCE_UNREADABLE ||
    code === HighlightErrorCode.HIGHLIGHT_SOURCE_TOO_LONG ||
    code === HighlightErrorCode.HIGHLIGHT_SOURCE_TOO_LARGE ||
    code === HighlightErrorCode.HIGHLIGHT_SOURCE_INCOMPLETE ||
    code === HighlightErrorCode.HIGHLIGHT_UPLOAD_INFECTED
  );
}

export function readHighlightUploadSession(): string | null {
  try {
    return window.sessionStorage.getItem(HIGHLIGHT_UPLOAD_SESSION_KEY);
  } catch {
    return null;
  }
}

export function writeHighlightUploadSession(uploadId: string | null): void {
  try {
    if (uploadId === null) {
      window.sessionStorage.removeItem(HIGHLIGHT_UPLOAD_SESSION_KEY);
    } else {
      window.sessionStorage.setItem(HIGHLIGHT_UPLOAD_SESSION_KEY, uploadId);
    }
  } catch {
    // Private windows may refuse storage: a reload then simply cannot cancel the old upload.
  }
}
