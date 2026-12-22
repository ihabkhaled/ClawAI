import { HighlightVisibility } from '@claw/shared-types';

/**
 * The time a row will go public. Only a PUBLIC row has one: any other keeps its stored time, unused,
 * for when it is PUBLIC again (ADR-313).
 */
export function highlightActivePublishAt(row: {
  visibility: string;
  publishAt?: Date | null;
}): Date | null {
  return row.visibility === String(HighlightVisibility.PUBLIC) ? (row.publishAt ?? null) : null;
}
