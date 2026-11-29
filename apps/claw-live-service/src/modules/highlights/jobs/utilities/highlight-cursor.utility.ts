import {
  HIGHLIGHT_CURSOR_MAX_CHARS,
  HIGHLIGHT_CURSOR_PATTERN,
} from '../constants/highlight-job.constants';
import type { HighlightListPosition } from '../types/highlight-job-records.types';

/**
 * The position after the last row of a page. It holds no authority: every query it feeds is still
 * scoped to its caller.
 */
export function encodeHighlightCursor(position: HighlightListPosition): string {
  return Buffer.from(`${String(position.createdAt.getTime())}.${position.id}`).toString(
    'base64url',
  );
}

/** Null for anything this service did not write. */
export function decodeHighlightCursor(cursor: string): HighlightListPosition | null {
  if (cursor.length > HIGHLIGHT_CURSOR_MAX_CHARS) return null;
  const match = HIGHLIGHT_CURSOR_PATTERN.exec(Buffer.from(cursor, 'base64url').toString('utf8'));
  const millis = match?.[1];
  const id = match?.[2];
  if (millis === undefined || id === undefined) return null;
  const createdAt = new Date(Number(millis));
  return Number.isNaN(createdAt.getTime()) ? null : { createdAt, id };
}
