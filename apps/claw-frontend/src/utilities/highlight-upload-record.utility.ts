import {
  HIGHLIGHT_UPLOAD_LOCK_NAME,
  HIGHLIGHT_UPLOAD_RECORD_KEY,
} from '@/constants/highlight-upload.constants';
import type { HighlightUploadRecord } from '@/types/highlight-upload.types';
import { deleteHighlightFileHandle } from '@/utilities/highlight-file-handle.utility';

function isRecord(value: unknown): value is HighlightUploadRecord {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const record = value as Record<string, unknown>;
  return (
    typeof record['uploadId'] === 'string' &&
    typeof record['ownerUserId'] === 'string' &&
    typeof record['sizeBytes'] === 'number' &&
    typeof record['extension'] === 'string' &&
    typeof record['lastModified'] === 'number' &&
    typeof record['name'] === 'string'
  );
}

export function readHighlightUploadRecord(): HighlightUploadRecord | null {
  try {
    const parsed: unknown = JSON.parse(
      window.localStorage.getItem(HIGHLIGHT_UPLOAD_RECORD_KEY) ?? 'null',
    );
    return isRecord(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export function writeHighlightUploadRecord(record: HighlightUploadRecord): void {
  try {
    window.localStorage.setItem(HIGHLIGHT_UPLOAD_RECORD_KEY, JSON.stringify(record));
  } catch {
    // Private windows may refuse storage: a reload then simply cannot continue the upload.
  }
}

/**
 * Forgets an unfinished upload and its file handle. With an id, only that upload's record goes
 * (another tab may have written a newer one); without one, everything (sign-out).
 */
export function clearHighlightUploadRecord(uploadId?: string): void {
  void deleteHighlightFileHandle(uploadId);
  try {
    if (uploadId !== undefined && readHighlightUploadRecord()?.uploadId !== uploadId) {
      return;
    }
    window.localStorage.removeItem(HIGHLIGHT_UPLOAD_RECORD_KEY);
  } catch {
    // Storage unavailable: nothing was stored either.
  }
}

/**
 * Takes the one upload lock of this browser: how to let it go, or null while another tab holds it.
 * A browser without Web Locks has nothing to hold.
 */
export function acquireHighlightUploadLock(): Promise<(() => void) | null> {
  if (typeof navigator === 'undefined' || navigator.locks === undefined) {
    return Promise.resolve(() => undefined);
  }
  return new Promise((resolve) => {
    void navigator.locks
      .request(HIGHLIGHT_UPLOAD_LOCK_NAME, { ifAvailable: true }, (lock) => {
        if (lock === null) {
          resolve(null);
          return Promise.resolve();
        }
        return new Promise<void>((release) => resolve(() => release()));
      })
      .catch(() => resolve(null));
  });
}

export async function isHighlightUploadHeldElsewhere(): Promise<boolean> {
  if (typeof navigator === 'undefined' || navigator.locks === undefined) {
    return false;
  }
  const { held } = await navigator.locks.query();
  return held?.some((lock) => lock.name === HIGHLIGHT_UPLOAD_LOCK_NAME) === true;
}
