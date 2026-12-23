import { FileErrorCode } from '@claw/shared-types';

import { DataError } from '../data.error';
import type { DataContext, Dataset, JsonReviverContext } from '../data.types';
import { RawNumber } from '../raw-number';
import { jsonKeys, keyOrderOf } from '../utilities/key-order.utility';
import { decodeText } from '../utilities/text.utility';
import { toTree } from '../utilities/tree.utility';

/** True when the JavaScript number can no longer say what was written. */
function losesDigits(source: string, value: number): boolean {
  if (!Number.isFinite(value) || (Number.isInteger(value) && !Number.isSafeInteger(value))) {
    return true;
  }
  const mantissa = source.split(/[eE]/)[0] ?? '';
  const digits = mantissa.replaceAll(/[-.]/g, '').replace(/^0+/, '');
  // invariant(math): a double holds 17 significant digits.
  return digits.replace(/0+$/, '').length > 17;
}

function keepNumbers(_: string, value: unknown, context?: JsonReviverContext): unknown {
  const source = context?.source;
  return typeof value === 'number' && source !== undefined && losesDigits(source, value)
    ? new RawNumber(source)
    : value;
}

function parseLines(text: string): unknown[] | null {
  const lines = text.split('\n').filter((line) => line.trim() !== '');
  if (lines.length < 2) {
    return null;
  }
  try {
    return lines.map((line) => JSON.parse(line, keepNumbers) as unknown);
  } catch {
    return null;
  }
}

/** JSON, or one JSON value per line (NDJSON). Big numbers keep their digits. */
function parseJson(text: string): unknown {
  try {
    return JSON.parse(text, keepNumbers) as unknown;
  } catch (error) {
    if (error instanceof RangeError) {
      throw new DataError(FileErrorCode.LIMIT_EXCEEDED, { limit: 'depth' });
    }
    const lines = parseLines(text);
    if (lines === null) {
      throw new DataError(FileErrorCode.SOURCE_CORRUPT, { reason: 'syntax' });
    }
    return lines;
  }
}

export function readJson(bytes: Buffer, context: DataContext): Promise<Dataset> {
  const text = decodeText(bytes);
  const tree = toTree(parseJson(text), context);
  // Only a file with keys such as "2023" needs the second look.
  const keyOrder = /"\d{1,10}"\s*:/.test(text) ? keyOrderOf(jsonKeys(text)) : undefined;
  return Promise.resolve({
    kind: 'tree',
    tree,
    notes: [],
    stringsOnly: false,
    ...(keyOrder && { keyOrder }),
  });
}
