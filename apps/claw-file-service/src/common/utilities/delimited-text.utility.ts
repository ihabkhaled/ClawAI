import { parse } from 'csv-parse/sync';

import type { TableLimits } from '../types/sheet-rows.types';
import { BoundedRows } from './bounded-rows.utility';

/**
 * A CSV or TSV file's rows, up to the limits. The only file-service importer of `csv-parse`
 * (rules/13). No more text is parsed than could fit, and parsing stops at the first row over a
 * limit, so nothing larger is ever held. Null when the text does not parse.
 */
export function delimitedRows(
  text: string,
  delimiter: string,
  limits: TableLimits,
): { rows: string[][]; cut: boolean } | null {
  const collected = new BoundedRows(limits);
  const sliced = text.length > limits.maxChars;
  const stop = new Error('limit reached');
  try {
    parse(sliced ? text.slice(0, limits.maxChars) : text, {
      delimiter,
      bom: true,
      relax_column_count: true,
      relax_quotes: true,
      skip_empty_lines: true,
      on_record: (record: string[]) => {
        collected.add(record);
        if (collected.full) {
          throw stop;
        }
        // Nothing is kept by the parser itself.
        return null;
      },
    });
  } catch (error: unknown) {
    // A cut text may end inside a quoted cell; the rows before it stand.
    if (error !== stop && !sliced) {
      return null;
    }
  }
  const rows = collected.takeTable();
  return { rows, cut: collected.cut || sliced };
}
