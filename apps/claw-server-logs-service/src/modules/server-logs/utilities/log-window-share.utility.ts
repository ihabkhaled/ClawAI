import type { StoredWindowRow } from '../types/log-window.types';

/**
 * Shares `maxRows` between the per-service lists of one window read.
 *
 * Each list is a service's own oldest rows. They are taken in round-robin by index, so a
 * service with more lines than its even share fills the gap a quiet service leaves, and a
 * flood in one service can never push another service's lines out of the window.
 *
 * The picked rows come back oldest first by `at`, every service's order kept between equal
 * times. When a row was left unpicked exactly one of them is appended after the cap, so the
 * response builder, which keeps the first `maxRows`, can still report `truncated: true`.
 */
export function shareWindowRowsByService(
  perService: StoredWindowRow[][],
  maxRows: number,
): StoredWindowRow[] {
  const lists = perService.filter((rows) => rows.length > 0);
  const picked: StoredWindowRow[] = [];
  let index = 0;
  let added = true;
  while (picked.length < maxRows && added) {
    added = false;
    for (const rows of lists) {
      const row = rows.at(index);
      if (row === undefined) {
        continue;
      }
      picked.push(row);
      added = true;
      if (picked.length === maxRows) {
        break;
      }
    }
    index += 1;
  }

  const ordered = picked
    .map((row, position) => ({ row, position }))
    .sort((a, b) => a.row.at.getTime() - b.row.at.getTime() || a.position - b.position)
    .map(({ row }) => row);
  const taken = new Set(picked);
  const leftOver = lists.flat().find((row) => !taken.has(row));
  return leftOver === undefined ? ordered : [...ordered, leftOver];
}
