import { csvSafeCell, FileLossNote } from '@claw/shared-types';
import { stringify } from 'csv-stringify/sync';

import type { Cell, DataWriter } from '../data.types';
import { cellText } from '../utilities/cell.utility';

/** Formula injection guard: whatever could run gets a leading quote, a number or a phone does not. */
function safeText(cell: Cell, notes: Set<FileLossNote>): string {
  const text = cellText(cell);
  const safe = csvSafeCell(text);
  if (safe !== text) {
    notes.add(FileLossNote.FORMATTING);
  }
  return safe;
}

export function delimitedWriter(delimiter: string): DataWriter {
  return (document, context) => {
    const table = 'tables' in document.content ? document.content.tables[0] : undefined;
    const notes = new Set<FileLossNote>();
    const records = table
      ? [table.columns, ...table.rows].map((row) => row.map((cell) => safeText(cell, notes)))
      : [];
    const text = stringify(records, {
      delimiter,
      record_delimiter: '\r\n',
      // The library quotes only its own line end: a lone \n inside a cell would split the row.
      quoted_match: /[\r\n]/,
      // A lone empty value must not become a blank line that the next reader skips.
      quoted_empty: table?.columns.length === 1,
    });
    const mark = context.values.csvBom ? '\uFEFF' : '';
    return Promise.resolve({ bytes: Buffer.from(`${mark}${text}`, 'utf8'), notes: [...notes] });
  };
}
