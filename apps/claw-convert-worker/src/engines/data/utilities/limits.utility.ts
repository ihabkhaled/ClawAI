import { FileErrorCode } from '@claw/shared-types';

import { DataError } from '../data.error';
import type { DataContext, Table } from '../data.types';

export function assertWithin(limit: string, got: number, max: number): void {
  if (got > max) {
    throw new DataError(FileErrorCode.LIMIT_EXCEEDED, { limit, got, max });
  }
}

/**
 * How much text the cells stand for. A sheet can repeat one long cell a million times, and an alias
 * one long value: held once in memory, written out every time.
 */
export function cellChars(tables: readonly Table[]): number {
  let chars = 0;
  for (const table of tables) {
    for (const row of table.rows) {
      for (const cell of row) {
        chars += typeof cell === 'string' ? cell.length : 0;
      }
    }
  }
  return chars;
}

/** Refuses with the number; nothing is ever cut. */
export function assertTables(tables: readonly Table[], context: DataContext): void {
  const { values } = context;
  assertWithin('tables', tables.length, values.maxTables);
  let cells = 0;
  for (const table of tables) {
    assertWithin('rows', table.rows.length, values.maxRows);
    assertWithin('columns', table.columns.length, values.maxColumns);
    cells += (table.rows.length + 1) * table.columns.length;
  }
  assertWithin('cells', cells, values.maxCells);
  assertWithin('inflatedBytes', cellChars(tables), values.maxInflatedBytes);
}
