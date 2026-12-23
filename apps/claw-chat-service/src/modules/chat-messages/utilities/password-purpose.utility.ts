import { ARCHIVE_PASSWORD_WINDOW_CHARS } from '../constants/archive-password.constants';
import {
  FILE_WORD_PATTERN,
  HANDS_OVER_PATTERN,
  LOCK_WORD_PATTERN,
  LOCKED_STATE_PATTERN,
  OPEN_WORD_PATTERN,
  PASSWORD_SENTENCE_END_PATTERN,
  PRINTED_THING_PATTERN,
} from '../constants/file-password.constants';
import { PasswordPurpose } from '../enums/password-purpose.enum';
import type { LocatedPassword } from '../types/archive-password.types';
import { hasPasswordLabel, readLabelled } from './archive-password.utility';

// oxlint-disable-next-line security/detect-non-literal-regexp -- the source is the literal pattern of file-password.constants
const everyLock = new RegExp(LOCK_WORD_PATTERN.source, 'giu');
// oxlint-disable-next-line security/detect-non-literal-regexp -- the source is the literal pattern of file-password.constants
const everyOpen = new RegExp(OPEN_WORD_PATTERN.source, 'giu');

/**
 * What each password of a message is for, by the words around it: "lock it with password X" locks
 * the file, "the wifi password is X" is content the user wants to read in it. A value with two
 * purposes counts as the one that must stay secret.
 */
export function passwordPurposes(text: string): ReadonlyMap<string, PasswordPurpose> {
  const located = readLabelled(text, false)
    .filter(({ hidden }) => hidden.length > 0)
    .sort((left, right) => left.index - right.index);
  const purposes = new Map<string, PasswordPurpose>();
  const whole = {
    isPrinted: !talksOfLocking(text) && PRINTED_THING_PATTERN.test(text),
    hasFile: FILE_WORD_PATTERN.test(text),
  };
  // Where the password before this one stood: "wifi password X and lock it with password Y".
  let from = 0;
  let last: LocatedPassword | undefined;
  for (const password of located) {
    if (last !== undefined && last.end < password.index) {
      from = last.end;
    }
    last = password;
    const purpose = purposeOf(text, password, from, whole);
    for (const value of password.hidden) {
      const known = purposes.get(value);
      if (known === undefined || known === PasswordPurpose.PRINTED) {
        purposes.set(value, purpose);
      }
    }
  }
  return purposes;
}

/** The values of a message that are content of what is asked for, so they are read as written. */
export function printedPasswords(text: string): string[] {
  return !PRINTED_THING_PATTERN.test(text)
    ? []
    : [...passwordPurposes(text)].flatMap(([value, purpose]) =>
        purpose === PasswordPurpose.PRINTED ? [value] : [],
      );
}

/** Does the message ask for a lock, or hand over the password of a locked file? */
export function talksOfLocking(text: string): boolean {
  return LOCK_WORD_PATTERN.test(text) || OPEN_WORD_PATTERN.test(text);
}

/** "lock it", and not "this locked file": something is to be locked. */
export function asksForLock(text: string): boolean {
  return LOCK_WORD_PATTERN.test(text.replaceAll(LOCKED_STATE_PATTERN, ' '));
}

/** Has the message a password that belongs to a file? */
export function concernsFilePassword(text: string): boolean {
  return (
    (FILE_WORD_PATTERN.test(text) || LOCK_WORD_PATTERN.test(text)) &&
    (hasPasswordLabel(text) || readLabelled(text, false).length > 0)
  );
}

function purposeOf(
  text: string,
  password: LocatedPassword,
  from: number,
  whole: { isPrinted: boolean; hasFile: boolean },
): PasswordPurpose {
  const { start, end } = sentenceAround(text, password);
  const before = text.slice(Math.max(start, from), password.index);
  const after = text.slice(password.end, end);
  const lead = verbIn(before);
  if (lead !== null) {
    return lead;
  }
  if (PRINTED_THING_PATTERN.test(before)) {
    return PasswordPurpose.PRINTED;
  }
  const follow = verbIn(after);
  if (follow !== null) {
    return follow;
  }
  if (whole.isPrinted) {
    return PasswordPurpose.PRINTED;
  }
  // "make a pdf with password 4821".
  return whole.hasFile && HANDS_OVER_PATTERN.test(before)
    ? PasswordPurpose.LOCK
    : PasswordPurpose.UNSURE;
}

/** The verb nearest to the password when both are there: "open it and lock it again with ...". */
function verbIn(text: string): PasswordPurpose | null {
  const lock = lastIndexOf(text, everyLock);
  const open = lastIndexOf(text, everyOpen);
  if (lock === -1 && open === -1) {
    return null;
  }
  return lock >= open ? PasswordPurpose.LOCK : PasswordPurpose.OPEN;
}

function lastIndexOf(text: string, pattern: RegExp): number {
  return [...text.matchAll(pattern)].at(-1)?.index ?? -1;
}

function sentenceAround(
  text: string,
  { index, end }: LocatedPassword,
): { start: number; end: number } {
  const floor = Math.max(0, index - ARCHIVE_PASSWORD_WINDOW_CHARS);
  const lead = [...text.slice(floor, index).matchAll(PASSWORD_SENTENCE_END_PATTERN)].at(-1);
  const rest = text.slice(end, end + ARCHIVE_PASSWORD_WINDOW_CHARS);
  const stop = [...rest.matchAll(PASSWORD_SENTENCE_END_PATTERN)].at(0);
  return {
    start: lead === undefined ? floor : floor + lead.index + lead[0].length,
    end: end + (stop?.index ?? rest.length),
  };
}
