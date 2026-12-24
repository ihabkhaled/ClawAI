import { pipeline } from 'node:stream/promises';

import { parse } from 'csv-parse';

import { OutputOrigin } from '../output-origin.enum';
import { decodeText } from '../utilities/text.utility';
import { byteSlices } from '../utilities/turn.utility';
import { VerifyCheck } from '../verify-check.enum';
import { failed } from '../verify-failure.error';
import { WRITER_CANNOT_MARKER } from '../verify.constants';
import type { StructureVerifier } from '../verify.types';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** `{ "content": "prose" }`: what the writer path makes of anything that is not JSON. */
function wrappedText(value: unknown): string | null {
  const content = isRecord(value) && Object.keys(value).length === 1 ? value['content'] : null;
  return typeof content === 'string' ? content : null;
}

function isEmptyJson(value: unknown): boolean {
  const bare = value === null || value === '';
  return bare || (typeof value === 'object' && Object.keys(value).length === 0);
}

export const verifyJson: StructureVerifier = async (bytes, { expected }) => {
  const source = decodeText(bytes);
  let value: unknown;
  try {
    value = JSON.parse(source);
  } catch {
    throw failed(VerifyCheck.CORRUPT);
  }
  const written = expected.origin === OutputOrigin.WRITER;
  const wrapped = written ? wrappedText(value) : null;
  // A wrapped refusal is handed on as text so it is named as a refusal, not as a wrapper.
  if (wrapped !== null && !wrapped.trimStart().startsWith(WRITER_CANNOT_MARKER)) {
    throw failed(VerifyCheck.WRAPPER);
  }
  if (written && isEmptyJson(value)) {
    throw failed(VerifyCheck.EMPTY);
  }
  return {
    text: wrapped ?? source,
    hasVisual: false,
    ...(Array.isArray(value) ? { rows: value.length } : {}),
  };
};

/** Records with the same number of cells each, split at `delimiter`. */
const delimitedVerifier =
  (delimiter: string): StructureVerifier =>
  async (bytes, { expected, signal }) => {
    decodeText(bytes);
    const lines: string[] = [];
    let columns = 0;
    let filled = false;
    const parser = parse({ bom: true, delimiter, skip_empty_lines: true });
    parser.on('data', (record: string[]) => {
      columns ||= record.length;
      filled ||= record.some((cell) => cell.trim().length > 0);
      lines.push(record.join(' '));
    });
    try {
      await pipeline(byteSlices(bytes, signal), parser);
    } catch {
      // Unequal column counts and broken quoting both land here.
      throw failed(VerifyCheck.CORRUPT);
    }
    const text = lines.join('\n');
    // A header with no row is what a model's apology or a heading becomes.
    const headerOnly =
      expected.origin === OutputOrigin.WRITER &&
      lines.length < 2 &&
      !text.startsWith(WRITER_CANNOT_MARKER);
    if (!filled || headerOnly) {
      throw failed(VerifyCheck.EMPTY);
    }
    return { text, hasVisual: false, rows: lines.length, columns };
  };

export const verifyCsv = delimitedVerifier(',');
export const verifyTsv = delimitedVerifier('\t');
