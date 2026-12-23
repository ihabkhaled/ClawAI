import type { FileErrorParams } from '@/types/file-card.types';
import type { FileTransformFailure, FileTransformView } from '@/types/file-studio.types';

import { listOf, textOf, textsOf, valueOf } from './unknown-record.utility';

function paramsOf(source: unknown): FileErrorParams | null {
  const value = valueOf(source, 'errorParams');
  if (typeof value !== 'object' || value === null) {
    return null;
  }
  return Object.fromEntries(
    Object.entries(value).filter(
      (entry): entry is [string, string | number] =>
        typeof entry[1] === 'string' || typeof entry[1] === 'number',
    ),
  );
}

function failureOf(source: unknown, label: string): FileTransformFailure {
  return { label, errorCode: textOf(source, 'errorCode'), errorParams: paramsOf(source) };
}

/**
 * What file-service made or refused for this turn, from `metadata.fileTransform.results`, or null. One result per
 * asked format; several results become one card.
 */
export function readFileTransform(
  metadata: Record<string, unknown> | null,
): FileTransformView | null {
  const results = listOf(metadata?.['fileTransform'], 'results');
  if (results.length === 0) {
    return null;
  }
  const done = results.filter((result) => valueOf(result, 'ok') === true);
  return {
    files: done
      .flatMap((result) => listOf(result, 'outputs'))
      .map((output) => ({
        fileId: textOf(output, 'fileId'),
        filename: textOf(output, 'filename') || null,
      }))
      .filter((file) => file.fileId !== ''),
    failures: results
      .filter((result) => valueOf(result, 'ok') !== true)
      .map((result) => failureOf(result, textOf(result, 'format').toUpperCase())),
    missed: done
      .flatMap((result) => listOf(result, 'missed'))
      .map((miss) => failureOf(miss, textOf(miss, 'name'))),
    lossNotes: [...new Set(done.flatMap((result) => textsOf(result, 'lossNotes')))],
    infos: done.map((result) => valueOf(result, 'info')).filter((info) => info !== undefined),
  };
}
