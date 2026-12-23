import { FileErrorCode } from '@claw/shared-types';
import { type Document, isScalar, parseAllDocuments, visit } from 'yaml';

import { DataError } from '../data.error';
import type { DataContext, Dataset } from '../data.types';
import { keyOrderOf } from '../utilities/key-order.utility';
import { decodeText } from '../utilities/text.utility';
import { toTree } from '../utilities/tree.utility';

function keysOf(documents: readonly Document.Parsed[]): string[] {
  const keys: string[] = [];
  for (const document of documents) {
    visit(document, {
      Pair: (_, { key }) => {
        keys.push(isScalar(key) ? String(key.value) : '');
      },
    });
  }
  return keys;
}

/** YAML 1.2 (so "NO" stays text); custom tags and alias bombs are refused. */
export function readYaml(bytes: Buffer, context: DataContext): Promise<Dataset> {
  const parsed = parseAllDocuments(decodeText(bytes), { intAsBigInt: true });
  const documents = Array.isArray(parsed) ? parsed : [];
  const values = documents.map((document) => {
    const [error] = document.errors;
    if (error !== undefined) {
      const line = error.linePos?.[0].line ?? 0;
      throw new DataError(FileErrorCode.SOURCE_CORRUPT, { reason: 'syntax', line });
    }
    if (document.warnings.some((warning) => warning.code === 'TAG_RESOLVE_FAILED')) {
      throw new DataError(FileErrorCode.REFUSED_UNSAFE, { reason: 'yaml_tag' });
    }
    try {
      return document.toJS({ maxAliasCount: context.values.maxAliasCount }) as unknown;
    } catch {
      throw new DataError(FileErrorCode.LIMIT_EXCEEDED, { limit: 'yamlAliases' });
    }
  });
  if (values.length === 0) {
    throw new DataError(FileErrorCode.SOURCE_CORRUPT, { reason: 'empty' });
  }
  const tree = toTree(values.length === 1 ? values[0] : values, context);
  const keyOrder = keyOrderOf(keysOf(documents));
  return Promise.resolve({
    kind: 'tree',
    tree,
    notes: [],
    stringsOnly: false,
    ...(keyOrder && { keyOrder }),
  });
}
