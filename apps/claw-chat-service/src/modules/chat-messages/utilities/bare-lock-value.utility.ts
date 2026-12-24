import {
  ARCHIVE_CLAUSE_END_PATTERN,
  ARCHIVE_CLAUSE_JOINERS,
  ARCHIVE_CLOSING_WORDS,
  ARCHIVE_NO_PASSWORD_READING,
  ARCHIVE_PASSWORD_WINDOW_CHARS,
} from '../constants/archive-password.constants';
import {
  BARE_VALUE_PATTERN,
  CIPHER_VERB_PATTERN,
  LOCK_OBJECT_WORDS,
  LOCK_PHRASE_MAX_WORDS,
  LOCK_VALUE_MAX_WORDS,
  OLD_PASSWORD_PATTERN,
} from '../constants/bare-lock-value.constants';
import {
  FILE_CLAUSE_JOINERS,
  FILE_WORD_PATTERN,
  LOCK_MEANS,
  LOCK_WORD_PATTERN,
  OPEN_WORD_PATTERN,
  PLAIN_WORD_PATTERN,
  SENTENCE_WORDS,
} from '../constants/file-password.constants';
import type { LocatedPassword, PasswordValues } from '../types/archive-password.types';

// oxlint-disable-next-line security/detect-non-literal-regexp -- the source is the literal pattern of file-password.constants
const everyLock = new RegExp(LOCK_WORD_PATTERN.source, 'giu');
// oxlint-disable-next-line security/detect-non-literal-regexp -- the source is the literal pattern of file-password.constants
const everyOpen = new RegExp(OPEN_WORD_PATTERN.source, 'giu');

/** Every value a lock or open verb is given with no word for it and no "with". */
export function valuesBesideLock(text: string): LocatedPassword[] {
  // "pdf مقفول 3131": beside a file, a number straight after the lock word is its password.
  const hasFile = FILE_WORD_PATTERN.test(text);
  const beside = (pattern: RegExp, opens: boolean): LocatedPassword[] =>
    [...text.matchAll(pattern)].map((match) => {
      const start = match.index + match[0].length;
      return { ...valueAfter(text, start, opens, hasFile && !opens), index: start, end: start };
    });
  return [...beside(everyLock, false), ...beside(everyOpen, true)];
}

/** "abc 123" in "lock with abc 123": plain words and a number that end the order, or null. */
export function lockPhrase(text: string, start: number): string | null {
  const [line = ''] = text.slice(start, start + ARCHIVE_PASSWORD_WINDOW_CHARS).split('\n', 1);
  const said: string[] = [];
  let length = 0;
  for (const match of line.matchAll(/\S+/gu)) {
    const [word] = match;
    if (said.length > 0 && isJoiner(word)) {
      break;
    }
    said.push(bare(word));
    length = match.index + word.length;
    if (said.length > LOCK_PHRASE_MAX_WORDS || ARCHIVE_CLAUSE_END_PATTERN.test(word)) {
      break;
    }
  }
  const plain = said.slice(0, -1);
  const isPhrase =
    plain.length > 0 &&
    said.length <= LOCK_PHRASE_MAX_WORDS &&
    /^\d{2,}$/u.test(said.at(-1) ?? '') &&
    !LOCK_MEANS.has(plain[0]?.toLowerCase() ?? '') &&
    plain.every((word) => PLAIN_WORD_PATTERN.test(word) && !isTalk(word));
  return isPhrase ? bare(line.slice(0, length)) : null;
}

/** "lock it with", "protect this file with": nothing but the file stands after the verb. */
export function isOfTheFile(order: string): boolean {
  const [verb = '', ...rest] = words(order);
  return !CIPHER_VERB_PATTERN.test(verb) && rest.slice(0, -1).every(isObject);
}

/** What opens a file is only tried on it, so it is never held to be sure. */
function valueAfter(
  text: string,
  from: number,
  opens: boolean,
  besideFile: boolean,
): PasswordValues {
  const window = text.slice(from, from + ARCHIVE_PASSWORD_WINDOW_CHARS);
  // "اقفلهم", "bloquéalo", "verrouille-le": the rest of the verb's own word is what is locked.
  const own = /^[-\p{L}\p{M}]*/u.exec(window)?.[0].length ?? 0;
  const line = window.slice(own);
  let objects = 0;
  let isApart = /^[,،:;、，：]/u.test(line);
  for (const match of [...line.matchAll(/[^\s,،、，]+[,،、，]*/gu)].slice(
    0,
    LOCK_VALUE_MAX_WORDS,
  )) {
    const [word] = match;
    const value = bare(word);
    if (BARE_VALUE_PATTERN.test(value)) {
      const rest = line.slice(match.index + word.length);
      const isSpoken = isApart || /^[(（"'«“]/u.test(word) || objects > 0;
      const isGiven = isSpoken || ((own > 0 || besideFile) && /^\d+$/u.test(value));
      if (!isGiven || isNamed(value) || !endsHere(word, rest)) {
        return ARCHIVE_NO_PASSWORD_READING;
      }
      return { clear: opens ? [] : [value], hidden: [value] };
    }
    if (!isObject(word) || /[!?؟。！？.]$/u.test(word)) {
      return ARCHIVE_NO_PASSWORD_READING;
    }
    objects += 1;
    isApart = /[,،:;、，：-]$/u.test(word);
  }
  return ARCHIVE_NO_PASSWORD_READING;
}

/** "the old one is X", "القديم هو X": the password the file has now. */
export function oldPasswords(text: string): LocatedPassword[] {
  return [...text.matchAll(OLD_PASSWORD_PATTERN)].map((match) => {
    const value = bare(match[1] ?? '');
    const isValue = BARE_VALUE_PATTERN.test(value) && !isNamed(value);
    return {
      clear: [],
      hidden:
        isValue && endsHere(match[0], text.slice(match.index + match[0].length)) ? [value] : [],
      index: match.index,
      end: match.index + match[0].length,
    };
  });
}

function endsHere(word: string, rest: string): boolean {
  const [next = ''] = words(rest.slice(0, ARCHIVE_PASSWORD_WINDOW_CHARS));
  return (
    next === '' ||
    /[)）"'»”\].,;:!?،؛。，、؟]$/u.test(word) ||
    /^[).,;!?،؛。，、؟]/u.test(next) ||
    ARCHIVE_CLOSING_WORDS.has(bare(next).toLowerCase()) ||
    isJoiner(next)
  );
}

function isJoiner(word: string): boolean {
  const joined = bare(word).toLowerCase();
  return (
    ARCHIVE_CLAUSE_JOINERS.has(joined) ||
    FILE_CLAUSE_JOINERS.has(joined) ||
    /^و\p{L}{3,}/u.test(joined)
  );
}

function isObject(word: string): boolean {
  const said = bare(word).toLowerCase();
  return said === '' || LOCK_OBJECT_WORDS.has(said) || FILE_WORD_PATTERN.test(said);
}

/** A method or a file has a name with digits in it too. */
function isNamed(value: string): boolean {
  return LOCK_MEANS.has(value.toLowerCase()) || /\.\p{L}[\p{L}\p{N}]{1,4}$/u.test(value);
}

function isTalk(word: string): boolean {
  return SENTENCE_WORDS.has(word.toLowerCase()) && word.toLowerCase() !== 'my';
}

/** The word without the quotes, brackets and marks around it. Each end is walked once: a pattern would go back. */
function bare(word: string): string {
  let start = 0;
  let end = word.length;
  while (start < end && /[("'`«“‘[{<（]/u.test(word.charAt(start))) {
    start += 1;
  }
  while (end > start && /[)"'`»”’\]}>.,;:،؛。，、）?؟]/u.test(word.charAt(end - 1))) {
    end -= 1;
  }
  return word.slice(start, end);
}

function words(text: string): string[] {
  return text.match(/\S+/gu) ?? [];
}
