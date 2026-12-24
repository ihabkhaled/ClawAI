import {
  FileErrorCode,
  FileFormat,
  type FileJob,
  type FileJobInput,
  type FileLossNote,
  type FileOp,
  FileOpType,
} from '@claw/shared-types';

import {
  DATE_CELL_FORMATS,
  NAMED_VALUE_FORMATS,
  ONE_TABLE_FORMATS,
  TREE_FORMATS,
} from '../data.constants';
import { DataError } from '../data.error';
import { DATA_READERS, DATA_WRITERS } from '../data.formats';
import type { DataContext, DataDocument, Dataset, Table } from '../data.types';
import { readDelimited } from '../readers/delimited.reader';
import { isEmptyRow } from './cell.utility';
import { readInput } from './io.utility';
import { assertTables, assertWithin } from './limits.utility';
import { applyOp, splitTables } from './ops.utility';
import { treeToTables } from './tree.utility';
import { typeTables } from './typing.utility';
import { verifyDocument } from './verify.utility';

async function readDataset(input: FileJobInput, context: DataContext): Promise<Dataset> {
  const read = DATA_READERS.get(input.format);
  if (read === undefined) {
    throw new DataError(FileErrorCode.UNSUPPORTED_FORMAT);
  }
  return read(await readInput(input.path), context, input.format);
}

/** CSV and XML hold only text; typed outputs get numbers back where that loses nothing. */
function datasetTables(
  dataset: Dataset,
  input: FileJobInput,
  output: FileFormat,
  notes: Set<FileLossNote>,
  context: DataContext,
): Table[] {
  const delimited = [FileFormat.CSV, FileFormat.TSV, FileFormat.TXT];
  const tables =
    dataset.kind === 'tree'
      ? treeToTables(dataset.tree, notes, context, dataset.keyOrder)
      : dataset.tables;
  const textOnly = dataset.kind === 'tree' ? dataset.stringsOnly : delimited.includes(input.format);
  return textOnly && !delimited.includes(output)
    ? typeTables(tables, DATE_CELL_FORMATS.has(output))
    : tables;
}

/** Sheets are chosen first, then merged, then the rest in the plan's order. */
function ordered(ops: readonly FileOp[]): FileOp[] {
  const rank = (op: FileOp): number => {
    if (op.type === FileOpType.SHEETS) {
      return 0;
    }
    return op.type === FileOpType.MERGE ? 1 : 2;
  };
  return ops.filter((op) => op.type !== FileOpType.SPLIT).sort((a, b) => rank(a) - rank(b));
}

/** Blank sheets hold nothing to convert, and workbooks routinely carry a few. */
function withData(tables: readonly Table[]): Table[] {
  const filled = tables.filter((table) => table.columns.length > 0);
  if (filled.length === 0) {
    throw new DataError(FileErrorCode.SOURCE_CORRUPT, { reason: 'empty' });
  }
  return filled;
}

function documentsOf(tables: Table[], job: FileJob): DataDocument[] {
  const split = job.ops.find((op) => op.type === FileOpType.SPLIT);
  const parts = split ? splitTables(tables, split, job.limits.maxOutputFiles) : tables;
  return split || ONE_TABLE_FORMATS.has(job.outputFormat)
    ? parts.map((table) => ({ name: table.name, content: { tables: [table] } }))
    : [{ name: parts[0]?.name ?? '', content: { tables: parts } }];
}

async function plan(
  job: FileJob,
  inputs: readonly FileJobInput[],
  notes: Set<FileLossNote>,
  context: DataContext,
): Promise<DataDocument[]> {
  const datasets: Dataset[] = [];
  for (const input of inputs) {
    const dataset = await readDataset(input, context);
    for (const note of dataset.notes) {
      notes.add(note);
    }
    datasets.push(dataset);
    job.signal.throwIfAborted();
  }
  const [first] = datasets;
  // A document going to another document format is not squeezed through a table.
  if (job.ops.length === 0 && first?.kind === 'tree' && TREE_FORMATS.has(job.outputFormat)) {
    return [{ name: '', content: { tree: first.tree } }];
  }
  let tables = datasets.flatMap((dataset, index) => {
    const input = inputs.at(index);
    return input === undefined
      ? []
      : datasetTables(dataset, input, job.outputFormat, notes, context);
  });
  assertTables(tables, context);
  for (const op of ordered(job.ops)) {
    // A sheet is chosen by its place in the file, blank ones included.
    tables = applyOp(op.type === FileOpType.SHEETS ? tables : withData(tables), op, context);
  }
  return documentsOf(withData(tables), job);
}

/**
 * CSV is reopened with the comma it was written with: a header such as `Sizes S|M|L` must not make
 * our own file fail. Every other format says for itself how it is read.
 */
async function verifyWritten(
  document: DataDocument,
  bytes: Buffer,
  format: FileFormat,
  context: DataContext,
): Promise<void> {
  const [table] = 'tables' in document.content ? document.content.tables : [];
  if (format !== FileFormat.CSV || table === undefined) {
    await verifyDocument(document, bytes, format, context);
    return;
  }
  const reopened = await readDelimited(bytes, context, format, ',').catch(() => null);
  const [read] = reopened?.kind === 'tables' ? reopened.tables : [];
  const rows = table.rows.filter((row) => !isEmptyRow(row)).length;
  if (read?.columns.length !== table.columns.length || read.rows.length !== rows) {
    throw new DataError(FileErrorCode.VERIFY_FAILED, { check: read ? 'counts' : 'reopen' });
  }
}

/** One long column name in many rows is refused before it is written, not when memory runs out. */
function assertNamesFit({ content }: DataDocument, job: FileJob): void {
  if (!('tables' in content) || !NAMED_VALUE_FORMATS.has(job.outputFormat)) {
    return;
  }
  const chars = content.tables.reduce(
    (sum, { columns, rows }) => sum + columns.join('').length * rows.length,
    0,
  );
  assertWithin('outputBytes', chars, job.limits.maxOutputBytes);
}

/** Reads, applies the plan, writes and reopens. Nothing touches disk here: all or nothing. */
export async function convertInputs(
  job: FileJob,
  inputs: readonly FileJobInput[],
  context: DataContext,
): Promise<{ files: { name: string; bytes: Buffer }[]; notes: FileLossNote[] }> {
  const notes = new Set<FileLossNote>();
  const documents = await plan(job, inputs, notes, context);
  if (documents.length > job.limits.maxOutputFiles) {
    throw new DataError(FileErrorCode.LIMIT_EXCEEDED, {
      limit: 'outputFiles',
      got: documents.length,
      max: job.limits.maxOutputFiles,
    });
  }
  const write = DATA_WRITERS.get(job.outputFormat);
  if (write === undefined) {
    throw new DataError(FileErrorCode.UNSUPPORTED_FORMAT);
  }
  const files: { name: string; bytes: Buffer }[] = [];
  for (const document of documents) {
    job.signal.throwIfAborted();
    assertNamesFit(document, job);
    const written = await write(document, context);
    await verifyWritten(document, written.bytes, job.outputFormat, context);
    for (const note of written.notes) {
      notes.add(note);
    }
    files.push({ name: document.name, bytes: written.bytes });
  }
  return { files, notes: [...notes] };
}
