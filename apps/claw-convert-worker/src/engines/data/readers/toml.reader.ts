import { FileErrorCode } from '@claw/shared-types';
import { parse } from 'smol-toml';

import { DataError } from '../data.error';
import type { DataContext, Dataset } from '../data.types';
import { decodeText } from '../utilities/text.utility';
import { toTree } from '../utilities/tree.utility';

export function readToml(bytes: Buffer, context: DataContext): Promise<Dataset> {
  const text = decodeText(bytes);
  let parsed: unknown;
  try {
    parsed = parse(text, { integersAsBigInt: 'asNeeded', maxDepth: context.values.maxDepth });
  } catch (error) {
    const line = (error as { line?: number }).line ?? 0;
    throw new DataError(FileErrorCode.SOURCE_CORRUPT, { reason: 'syntax', line });
  }
  const tree = toTree(parsed, context);
  return Promise.resolve({ kind: 'tree', tree, notes: [], stringsOnly: false });
}
