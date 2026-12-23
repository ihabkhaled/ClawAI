import { FILE_LEXICONS } from '../constants/file-lexicon.constants';
import type { FileReading } from '../types/file-lexicon.types';
import { isStoredProgramFile, readEditTokens } from './file-edit-words.utility';
import { readTokens } from './file-lexicon.utility';
import { isFileMentionOnly } from './file-mention.utility';
import { normalizeFileText } from './file-normalize.utility';
import { findFormatMentions } from './file-text.utility';
import { hasKind } from './file-token.utility';

function readingsOf(message: string): FileReading[] {
  const text = normalizeFileText(message);
  const mentions = findFormatMentions(text);
  return FILE_LEXICONS.map((lexicon) => readTokens(text, mentions, lexicon));
}

/**
 * Whether the words are about a file the user has: "convert my file", "عدل الصوره". Used when a model says
 * "file" and nothing else and none is in the chat, so a joke, or a question about Excel, is not answered
 * with "what exactly should I change?".
 */
export function pointsToAFile(message: string): boolean {
  const text = normalizeFileText(message);
  return isFileMentionOnly(text) || isStoredProgramFile(readEditTokens(text))
    ? false
    : readingsOf(message).some(
        (reading) =>
          hasKind(reading, 'file') ||
          (hasKind(reading, 'media') && hasKind(reading, 'change', 'smaller')) ||
          (hasKind(reading, 'work') && hasKind(reading, 'possessive') && !hasKind(reading, 'make')),
      );
}

/** "make a resume", "اعملي pdf عن القهوه": a document to write, whatever the model left out. */
export function asksForADocument(message: string): boolean {
  return readingsOf(message).some(
    (reading) => hasKind(reading, 'make', 'change') && hasKind(reading, 'work', 'format', 'file'),
  );
}
