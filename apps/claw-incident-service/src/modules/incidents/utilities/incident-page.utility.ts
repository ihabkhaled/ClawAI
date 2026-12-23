import type { IncidentPage } from '../types/incident-view.types';

/** Lists read one row more than asked, so a full page knows whether another one follows without a count query. */
export function toIncidentPage<Row, View>(
  rows: readonly Row[],
  limit: number,
  cursorOf: (row: Row) => string,
  toView: (row: Row) => View,
): IncidentPage<View> {
  const shown = rows.slice(0, limit);
  const last = shown.at(-1);
  return {
    items: shown.map((row) => toView(row)),
    nextCursor: rows.length > limit && last !== undefined ? cursorOf(last) : null,
  };
}
