import { ArchiveResultCode } from '@claw/shared-types';

import type { ArchiveResultData } from '@/types/archive-result.types';

/**
 * What chat-service stored when file-service opened or re-packed an archive (ADR-312), or null.
 * The message's English text is a fallback for other clients; the interface renders this.
 */
export function readArchiveResult(
  metadata: Record<string, unknown> | null,
): ArchiveResultData | null {
  const value = metadata?.['archiveResult'];
  if (typeof value !== 'object' || value === null) {
    return null;
  }
  const code = Object.values(ArchiveResultCode).find(
    (known) => known === Reflect.get(value, 'code'),
  );
  if (code === undefined) {
    return null;
  }
  const skipped: unknown = Reflect.get(value, 'skipped');
  const fileIds: unknown = metadata?.['deliveredFileIds'];
  return {
    code,
    reasonCode: textOf(value, 'reasonCode') || null,
    sourceName: textOf(value, 'sourceName'),
    outputName: textOf(value, 'outputName'),
    encrypted: Reflect.get(value, 'encrypted') === true,
    weakEncryption: Reflect.get(value, 'weakEncryption') === true,
    lostLock: Reflect.get(value, 'lostLock') === true,
    fileCount: countOf(value, 'fileCount'),
    skippedCount: countOf(value, 'skippedCount'),
    skippedPaths: Array.isArray(skipped)
      ? skipped.map((entry) => textOf(Object(entry) as object, 'path')).filter(Boolean)
      : [],
    fileIds: Array.isArray(fileIds)
      ? fileIds.filter((id): id is string => typeof id === 'string')
      : [],
  };
}

function textOf(source: object, key: string): string {
  const value: unknown = Reflect.get(source, key);
  return typeof value === 'string' ? value : '';
}

function countOf(source: object, key: string): number {
  const value: unknown = Reflect.get(source, key);
  return typeof value === 'number' ? value : 0;
}
