import { parquetMetadata } from 'hyparquet';

import { assertHolds, assertIntact, assertType } from '../utilities/facts.utility';
import type { StructureVerifier } from '../verify.types';

const MARK = 'PAR1';

/** The footer parses, and every column of every row group lies inside the file and holds its rows. */
export const verifyParquet: StructureVerifier = async (bytes) => {
  assertType(bytes.toString('latin1', 0, 4) === MARK);
  assertIntact(bytes.toString('latin1', bytes.length - 4) === MARK);
  // A copy: the parser reads a whole ArrayBuffer, and a small Buffer shares one with others.
  const metadata = parquetMetadata(Uint8Array.from(bytes).buffer);
  const footer = bytes.length - 8 - bytes.readUInt32LE(bytes.length - 8);
  let rows = 0;
  for (const group of metadata.row_groups) {
    rows += Number(group.num_rows);
    for (const { meta_data: column } of group.columns) {
      assertIntact(column !== undefined);
      const from = Number(column.dictionary_page_offset ?? column.data_page_offset);
      assertIntact(from >= 4 && from + Number(column.total_compressed_size) <= footer);
    }
  }
  const columns = metadata.schema.filter((field) => field.num_children === undefined).length;
  assertHolds(columns > 0);
  assertIntact(rows === Number(metadata.num_rows));
  // Like the other tables, the header counts as a row.
  return { text: '', hasVisual: true, rows: rows + 1, columns };
};
