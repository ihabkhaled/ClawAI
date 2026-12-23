import { CsvError, parse } from 'csv-parse/sync';

/**
 * Text that already is CSV, as rows, or null when it is not CSV.
 *
 * csv-parse 7 types a sync parse without `columns` as `string[][]`, so there
 * is no cast, and it exports CsvError: only "this is not CSV" means null. Any
 * other throw is a bug and is not mistaken for plain text.
 */
export function csvRows(content: string): string[][] | null {
  if (!content.includes(',') || !content.includes('\n')) {
    return null;
  }
  try {
    return parse(content, {
      bom: true,
      relax_column_count: true,
      skip_empty_lines: true,
      trim: true,
    });
  } catch (error: unknown) {
    if (error instanceof CsvError) {
      return null;
    }
    throw error;
  }
}

/** The same, only for text that can be nothing else: a header, and every row a part of it. */
export function strictCsvRows(content: string): string[][] | null {
  const rows = csvRows(content);
  const columns = rows?.[0]?.length ?? 0;
  const isTable =
    rows !== null &&
    rows.length > 1 &&
    columns > 1 &&
    rows.every((row) => row.length > 1 && row.length <= columns);
  return isTable ? rows : null;
}

/** Every non-empty line as a one-column row. */
export function lineRows(content: string): string[][] {
  return content
    .split('\n')
    .filter((line) => line.trim().length > 0)
    .map((line) => [line]);
}

/** Rows filled up to one width: a reader refuses a CSV whose rows differ. */
export function padRows(rows: string[][]): string[][] {
  const columns = rows.reduce((most, row) => Math.max(most, row.length), 0);
  return rows.map((row) => [...row, ...Array.from({ length: columns - row.length }, () => '')]);
}

/**
 * Several tables as the one a CSV can hold, so none is left out: rows under the same header follow
 * each other, and a table with another header keeps that header as a row.
 */
export function stackTables(tables: string[][][]): string[][] {
  const [first = [], ...others] = tables;
  const header = JSON.stringify(first[0]);
  return [
    ...first,
    ...others.flatMap((rows) => (JSON.stringify(rows[0]) === header ? rows.slice(1) : rows)),
  ];
}
