import { FileErrorCode, FileLossNote } from '@claw/shared-types';
import { type Compressors, parquetMetadata, parquetReadObjects } from 'hyparquet';
import { brotliDecompressSync, gunzipSync, zstdDecompressSync } from 'node:zlib';

import { DEFAULT_TABLE_NAME, PARQUET_CODECS, PARQUET_MAGIC } from '../data.constants';
import { DataError } from '../data.error';
import type { Cell, DataContext, Dataset, Table } from '../data.types';
import { fromBigInt } from '../utilities/cell.utility';
import { assertTables, assertWithin } from '../utilities/limits.utility';

function cellOf(value: unknown, notes: Set<FileLossNote>): Cell {
  if (typeof value === 'bigint') {
    return fromBigInt(value);
  }
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    return value;
  }
  if (value === null || value === undefined) {
    return null;
  }
  if (value instanceof Date) {
    return value;
  }
  notes.add(FileLossNote.LAYOUT);
  return value instanceof Uint8Array
    ? Buffer.from(value).toString('base64')
    : JSON.stringify(value, (_, item: unknown) =>
        typeof item === 'bigint' ? item.toString() : item,
      );
}

/** Snappy is built into the library. What the pages of one file give together is counted. */
function decompressors(context: DataContext): Compressors {
  const { maxInflatedBytes } = context.values;
  let total = 0;
  const counted =
    (open: (bytes: Uint8Array, options: { maxOutputLength: number }) => Uint8Array) =>
    (bytes: Uint8Array): Uint8Array => {
      const page = open(bytes, { maxOutputLength: maxInflatedBytes });
      total += page.length;
      assertWithin('inflatedBytes', total, maxInflatedBytes);
      return page;
    };
  return {
    GZIP: counted(gunzipSync),
    ZSTD: counted(zstdDecompressSync),
    BROTLI: counted(brotliDecompressSync),
  };
}

function assertCodecs(metadata: ReturnType<typeof parquetMetadata>): void {
  const codecs = metadata.row_groups.flatMap((group) =>
    group.columns.map((column) => column.meta_data?.codec ?? 'UNCOMPRESSED'),
  );
  if (codecs.some((codec) => !PARQUET_CODECS.has(codec))) {
    throw new DataError(FileErrorCode.UNSUPPORTED_SOURCE, { reason: 'parquet_codec' });
  }
}

/** Row and inflated sizes are read from the footer and refused before any column is decoded. */
function assertFooter(
  metadata: ReturnType<typeof parquetMetadata>,
  context: DataContext,
): string[] {
  const rows = Number(metadata.num_rows);
  assertWithin('rows', rows, context.values.maxRows);
  const inflated = metadata.row_groups.reduce(
    (total, group) => total + Number(group.total_byte_size),
    0,
  );
  assertWithin('inflatedBytes', inflated, context.values.maxInflatedBytes);
  // Only the top-level columns: a nested one is followed by its own children.
  const [root, ...elements] = metadata.schema;
  const columns: string[] = [];
  let nested = 0;
  for (const element of elements) {
    if (nested > 0) {
      nested += (element.num_children ?? 0) - 1;
      continue;
    }
    if (columns.length >= (root?.num_children ?? 0)) {
      break;
    }
    columns.push(element.name);
    nested = element.num_children ?? 0;
  }
  assertWithin('columns', columns.length, context.values.maxColumns);
  assertWithin('cells', columns.length * rows, context.values.maxCells);
  return columns;
}

export async function readParquet(bytes: Buffer, context: DataContext): Promise<Dataset> {
  if (!bytes.subarray(0, PARQUET_MAGIC.length).equals(PARQUET_MAGIC)) {
    throw new DataError(FileErrorCode.SOURCE_CORRUPT, { reason: 'not_parquet' });
  }
  const file = new Uint8Array(bytes).buffer;
  const notes = new Set<FileLossNote>();
  let table: Table;
  try {
    const metadata = parquetMetadata(file);
    const columns = assertFooter(metadata, context);
    assertCodecs(metadata);
    const compressors = decompressors(context);
    const records = await parquetReadObjects({ file, metadata, compressors });
    table = {
      name: DEFAULT_TABLE_NAME,
      columns,
      rows: records.map((record) => {
        const values = new Map<string, unknown>(Object.entries(record));
        return columns.map((column) => cellOf(values.get(column), notes));
      }),
    };
  } catch (error) {
    throw error instanceof DataError
      ? error
      : new DataError(FileErrorCode.SOURCE_CORRUPT, { reason: 'parquet' });
  }
  assertTables([table], context);
  return { kind: 'tables', tables: [table], notes: [...notes] };
}
