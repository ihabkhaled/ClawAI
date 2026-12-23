import { type ChatMessage, MessageRole } from '../../../generated/prisma';
import { ARCHIVE_WORD_PATTERN } from '../constants/archive-password.constants';
import type { PasswordReading } from '../types/archive-password.types';
import { readPasswords, redactCandidates } from './archive-password.utility';
import { concernsFilePassword, printedPasswords } from './password-purpose.utility';
import { waitsForFilePassword } from '../../file-turn/utilities/file-turn-state.utility';
import { askedForAPassword, fileIdsOf, lastArchiveResult } from './archive-turn.utility';

/** Set on the stored row of a message sent as the answer to our password question. */
export function answersPasswordQuestion(metadata: unknown): boolean {
  return (
    typeof metadata === 'object' &&
    metadata !== null &&
    Reflect.get(metadata, 'answersArchivePassword') === true
  );
}

/** What each of the user's messages says about a password, oldest first. */
export function readUserPasswords(
  messages: readonly ChatMessage[],
): Array<PasswordReading & { message: ChatMessage }> {
  return messages.flatMap((message, index) => {
    if (message.role !== MessageRole.USER) {
      return [];
    }
    const answers =
      answersPasswordQuestion(message.metadata) ||
      askedForAPassword(lastArchiveResult(messages.slice(0, index))) ||
      waitsForFilePassword(messages.slice(0, index));
    return [{ message, ...readPasswords(message.content, answers) }];
  });
}

/**
 * The window (oldest first) with every file password replaced, for anything a model will read: one
 * of an archive, a PDF, an Office file or a link. A password-shaped or confirmed value is replaced
 * everywhere; a plain word only where it was given. What the user wants printed, like the Wi-Fi of
 * a sign, stays. A chat with no file and no talk of one is left as it is.
 */
export function redactArchiveHistory(messages: ChatMessage[]): ChatMessage[] {
  if (!messages.some((message) => concernsArchive(message))) {
    return messages;
  }
  const read = readUserPasswords(messages);
  const printed = new Map(
    read.map((entry) => [
      entry.message,
      new Set(entry.hidden.length === 0 ? [] : printedPasswords(entry.message.content)),
    ]),
  );
  const secret = (values: string[], message: ChatMessage): string[] =>
    values.filter((value) => printed.get(message)?.has(value) !== true);
  const everywhere = read.flatMap((entry) => secret(entry.kept, entry.message));
  const own = new Map(read.map((entry) => [entry.message, secret(entry.hidden, entry.message)]));
  return messages.map((message) => {
    const hidden = [...new Set([...everywhere, ...(own.get(message) ?? [])])];
    const content = redactCandidates(message.content, hidden);
    return content === message.content ? message : { ...message, content };
  });
}

/** The turn's own files plus the archive an earlier turn attached, when this one asks about it. */
export function withArchiveFileIds(
  fileIds: string[] | undefined,
  archiveFileIds: readonly string[],
): string[] | undefined {
  return archiveFileIds.length === 0
    ? fileIds
    : [...new Set([...(fileIds ?? []), ...archiveFileIds])];
}

function concernsArchive(message: ChatMessage): boolean {
  return (
    fileIdsOf(message).length > 0 ||
    answersPasswordQuestion(message.metadata) ||
    ARCHIVE_WORD_PATTERN.test(message.content) ||
    lastArchiveResult([message]) !== null ||
    waitsForFilePassword([message]) ||
    (message.role === MessageRole.USER && concernsFilePassword(message.content))
  );
}
