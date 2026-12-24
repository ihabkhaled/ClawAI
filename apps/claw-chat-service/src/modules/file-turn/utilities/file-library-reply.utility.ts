import type { FileLibraryQuery } from '@claw/shared-types';

import type { ConfirmationLocale } from '../../chat-messages/types/save-to-context.types';
import { FileDeleteStatus } from '../enums/file-delete-status.enum';
import type { FileDeleteCard, FileLibrarySearch } from '../types/file-library.types';
import { fileTurnText } from './file-turn-reply.utility';

export function searchOf(query: FileLibraryQuery | undefined): FileLibrarySearch {
  return {
    ...(query?.name === undefined || query.name.trim() === '' ? {} : { query: query.name }),
    ...(query?.kind === undefined ? {} : { kind: query.kind }),
    ...(query?.createdAfter === undefined ? {} : { createdAfter: query.createdAfter }),
    ...(query?.createdBefore === undefined ? {} : { createdBefore: endOfDay(query.createdBefore) }),
  };
}

/** True when the request says which files: a name, a kind or a date. Else it would mean every file. */
export function saysWhich(query: FileLibraryQuery | undefined): boolean {
  return Object.keys(searchOf(query)).length > 0;
}

/** Both days are included: "until Monday" means the whole of Monday. */
export function endOfDay(date: string): string {
  return /^\d{4}-\d{2}-\d{2}$/u.test(date) ? `${date}T23:59:59.999Z` : date;
}

export function names(items: readonly { filename: string }[]): string {
  return items.map((item) => item.filename).join(', ');
}

export function deleteText(card: FileDeleteCard, locale: ConfirmationLocale): string {
  if (card.status === FileDeleteStatus.CANCELLED) {
    return fileTurnText('kept', locale);
  }
  if (card.status === FileDeleteStatus.EXPIRED) {
    return fileTurnText('deleteExpired', locale);
  }
  const deleted = card.deleted ?? [];
  const failed =
    card.status === FileDeleteStatus.FAILED && (card.failed ?? []).length === 0
      ? card.items
      : (card.failed ?? []);
  return [
    ...(deleted.length === 0 ? [] : [fileTurnText('deleted', locale, { name: names(deleted) })]),
    ...(failed.length === 0 ? [] : [fileTurnText('deleteFailed', locale, { name: names(failed) })]),
  ].join(' ');
}
