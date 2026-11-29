import { HIGHLIGHT_AUTO_KEY_PREFIX } from '../constants/highlight-publication.constants';

/**
 * An upload a job queued by itself. Nobody looked at it first, so it is always private: queued
 * private, sent private and never changed to anything else here.
 */
export function isHighlightAutomaticUpload(row: { idempotencyKey: string | null }): boolean {
  return row.idempotencyKey?.startsWith(HIGHLIGHT_AUTO_KEY_PREFIX) === true;
}
