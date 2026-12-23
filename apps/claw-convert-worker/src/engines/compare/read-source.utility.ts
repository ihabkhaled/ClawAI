/* oxlint-disable security/detect-non-literal-fs-filename -- worker-named inputs, engine-named outputs */
import { readFile } from 'node:fs/promises';

import {
  FileErrorCode,
  FileFormat,
  type FileJob,
  type FileJobInput,
  FileLossNote,
} from '@claw/shared-types';

import type { DataReader } from '../data/data.types';
import { readDelimited } from '../data/readers/delimited.reader';
import { readJson } from '../data/readers/json.reader';
import { readOds } from '../data/readers/ods.reader';
import { readParquet } from '../data/readers/parquet.reader';
import { readToml } from '../data/readers/toml.reader';
import { readXlsx } from '../data/readers/xlsx.reader';
import { readXml } from '../data/readers/xml.reader';
import { readYaml } from '../data/readers/yaml.reader';
import { decodeText } from '../data/utilities/text.utility';
import { DOCUMENT_FORMATS, TEXT_FORMATS } from './compare.constants';
import { CompareNote, CompareReason, SourceKind } from './compare.enum';
import { assertWithin, CompareError } from './compare.error';
import type { CompareSettingValues, Source, TextLine } from './compare.types';
import { readOfficeLines } from './read-office.utility';
import { readPdfLines } from './read-pdf.utility';

const DATA_READERS = new Map<FileFormat, DataReader>([
  [FileFormat.CSV, readDelimited],
  [FileFormat.TSV, readDelimited],
  [FileFormat.JSON, readJson],
  [FileFormat.YAML, readYaml],
  [FileFormat.XML, readXml],
  [FileFormat.TOML, readToml],
  [FileFormat.XLSX, readXlsx],
  [FileFormat.ODS, readOds],
  [FileFormat.PARQUET, readParquet],
]);

/** Line endings, trailing spaces and Unicode spelling are not differences. */
export function normalise(lines: readonly TextLine[]): TextLine[] {
  return lines.map((line) => ({ ...line, text: line.text.normalize('NFC').trimEnd() }));
}

function textLines(bytes: Buffer): TextLine[] {
  const texts = decodeText(bytes).split(/\r\n|\r|\n/);
  if (texts.at(-1) === '') {
    texts.pop();
  }
  return texts.map((text, index) => ({ text, line: index + 1 }));
}

async function readData(
  reader: DataReader,
  job: FileJob,
  input: FileJobInput,
  values: CompareSettingValues,
): Promise<Source> {
  const { format } = input;
  const context = { values: values.data, maxEntries: job.limits.maxEntries };
  const data = await reader(await readFile(input.path), context, format);
  const lossy = data.notes.some(
    (note) => note === FileLossNote.FORMATTING || note === FileLossNote.FORMULAS,
  );
  const notes = lossy ? [CompareNote.VALUES_ONLY] : [];
  return data.kind === 'tables'
    ? { kind: SourceKind.TABLES, format, tables: data.tables, notes }
    : { kind: SourceKind.TREE, format, tree: data.tree, stringsOnly: data.stringsOnly, notes };
}

async function readLines(
  job: FileJob,
  input: FileJobInput,
  index: number,
  values: CompareSettingValues,
  deadline: number,
): Promise<TextLine[]> {
  if (TEXT_FORMATS.has(input.format)) {
    return textLines(await readFile(input.path));
  }
  if (input.format === FileFormat.PDF) {
    return readPdfLines(job, input.path, index, values.maxTextBytes, deadline);
  }
  const bounds = { maxEntries: job.limits.maxEntries, maxTextBytes: values.maxTextBytes };
  const lines = await readOfficeLines(await readFile(input.path), input.format, bounds);
  if (lines.every((line) => line.text.trim() === '')) {
    throw new CompareError(FileErrorCode.UNSUPPORTED_SOURCE, {
      reason: CompareReason.NO_TEXT_LAYER,
    });
  }
  return lines;
}

export async function readSource(
  job: FileJob,
  input: FileJobInput,
  index: number,
  values: CompareSettingValues,
  deadline: number,
): Promise<Source> {
  const reader = DATA_READERS.get(input.format);
  if (reader !== undefined) {
    return readData(reader, job, input, values);
  }
  const lines = await readLines(job, input, index, values, deadline);
  assertWithin('lines', lines.length, values.maxLines);
  const notes = [CompareNote.WHITESPACE];
  if (DOCUMENT_FORMATS.has(input.format)) {
    notes.push(CompareNote.TEXT_ONLY);
  }
  return { kind: SourceKind.LINES, format: input.format, lines: normalise(lines), notes };
}
