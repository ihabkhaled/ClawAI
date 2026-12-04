import { HIGHLIGHT_AUTO_KEY_PREFIX } from '../constants/highlight-publication.constants';

/**
 * An upload a job queued by itself, marked by its idempotency key (a request header cannot contain
 * `/`). It goes out with the visibility the user chose for the job (ADR-270).
 */
export function isHighlightAutomaticUpload(row: { idempotencyKey: string | null }): boolean {
  return row.idempotencyKey?.startsWith(HIGHLIGHT_AUTO_KEY_PREFIX) === true;
}
