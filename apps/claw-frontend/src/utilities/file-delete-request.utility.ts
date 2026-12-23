import { FileDeleteStatus } from '@/enums/file-delete-status.enum';
import type { FileDeleteRequestView } from '@/types/file-studio.types';
import type { TranslateFunction } from '@/types/i18n.types';

import { displayFileName } from './file-card.utility';
import { countOf, listOf, textOf, valueOf } from './unknown-record.utility';

const namesOf = (source: unknown, key: string): string[] =>
  listOf(source, key)
    .map((item) => textOf(item, 'filename'))
    .filter(Boolean);

/** A delete the user asked for in this chat, from `metadata.fileDelete`, or null. */
export function readFileDelete(
  metadata: Record<string, unknown> | null,
): FileDeleteRequestView | null {
  const value = metadata?.['fileDelete'];
  const status = Object.values(FileDeleteStatus).find(
    (known) => known === valueOf(value, 'status'),
  );
  const items = listOf(value, 'items')
    .map((item) => ({
      fileId: textOf(item, 'fileId'),
      filename: textOf(item, 'filename'),
      sizeBytes: countOf(item, 'sizeBytes'),
      extractedFiles: countOf(item, 'extractedFiles'),
    }))
    .filter((item) => item.fileId !== '');
  // Without the list there is nothing to agree to, so no confirm button may appear.
  if (status === undefined || (status === FileDeleteStatus.NEEDS_CONFIRM && items.length === 0)) {
    return null;
  }
  return { status, items, deleted: namesOf(value, 'deleted'), failed: namesOf(value, 'failed') };
}

/** What a finished, cancelled or expired delete says. */
export function fileDeleteOutcomeText(
  { status, deleted, failed }: FileDeleteRequestView,
  t: TranslateFunction,
): string {
  const list = (names: readonly string[]): string => names.map(displayFileName).join(', ');
  switch (status) {
    case FileDeleteStatus.DELETED:
      return t('chat.fileCard.remove.deleted', { names: list(deleted) });
    case FileDeleteStatus.PARTIAL:
      return t('chat.fileCard.remove.partial', { names: list(failed) });
    case FileDeleteStatus.EXPIRED:
      return t('chat.fileCard.remove.expired');
    case FileDeleteStatus.CANCELLED:
      return t('chat.fileCard.remove.kept');
    case FileDeleteStatus.FAILED:
    case FileDeleteStatus.NEEDS_CONFIRM:
      return t('chat.fileCard.remove.failed');
  }
}
