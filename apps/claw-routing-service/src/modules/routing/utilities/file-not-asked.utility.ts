import { FILE_INTENT_STRONG_WORDS } from '../constants/file-intent.constants';
import {
  FILE_PAGE_FORMATS,
  FILE_SOURCE_PHRASES,
  FILE_STILL_WANTED,
  FILE_UI_PARTS,
  FILE_UI_WIDGETS,
  FILE_UNSPACED_SCRIPT,
} from '../constants/file-not-asked.constants';
import { normalizeFileText } from './file-normalize.utility';
import { findFormatMentions } from './file-text.utility';

function startsWord(text: string, at: number, phrase: string): boolean {
  return FILE_UNSPACED_SCRIPT.test(phrase) || !/\p{L}/u.test(text.charAt(at - 1));
}

function holds(text: string, phrases: readonly string[]): boolean {
  return phrases.map(normalizeFileText).some((phrase) => {
    const at = text.indexOf(phrase);
    return at !== -1 && startsWord(text, at, phrase);
  });
}

/** "write a css file upload button": the file is a part of a screen, and code is asked for. */
export function asksForInterfacePiece(text: string): boolean {
  return (
    holds(text, FILE_UI_WIDGETS) &&
    holds(text, FILE_UI_PARTS) &&
    findFormatMentions(text).every((mention) => FILE_PAGE_FORMATS.has(mention.format))
  );
}

function sourcePhrases(): string[] {
  return FILE_SOURCE_PHRASES.flatMap(({ before, nouns, after }) =>
    before.flatMap((lead) =>
      nouns.flatMap((noun) =>
        after.map((tail) => normalizeFileText(`${lead} ${noun}${tail}`.replace(/^ /u, ''))),
      ),
    ),
  );
}

/** The message without the words that say where to look. */
function withoutSources(text: string): string {
  return sourcePhrases()
    .sort((a, b) => b.length - a.length)
    .reduce((rest, phrase) => {
      const at = rest.indexOf(phrase);
      const end = at + phrase.length;
      const whole = at !== -1 && startsWord(rest, at, phrase) && !/^[a-z]/u.test(rest.slice(end));
      return whole ? `${rest.slice(0, at)} ${rest.slice(end)}` : rest;
    }, text);
}

/** "give me 5 facts from the document": the only file named is the one to read. */
export function asksAboutAFile(text: string): boolean {
  const rest = withoutSources(text);
  return (
    rest !== text &&
    !FILE_STILL_WANTED.test(rest) &&
    findFormatMentions(rest).length === 0 &&
    !rest.split(/[^\p{L}\p{M}]+/u).some((word) => FILE_INTENT_STRONG_WORDS.includes(word))
  );
}
