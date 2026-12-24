import type { FileFormat } from '@claw/shared-types';
import { FILE_DEMONSTRATIVES } from '../constants/file-fallback.constants';
import {
  FILE_AROUND_FORMAT_CLASSES,
  FILE_BEFORE_SUBJECT_CLASSES,
  FILE_BETWEEN_WORK_CLASSES,
  FILE_DESCRIBING_CLASSES,
  FILE_EXISTING_CLASSES,
  FILE_INLINE_FORMATS,
  FILE_NEVER_NEW_FORMATS,
  FILE_QUESTION_MARK,
  FILE_QUIET_CLASSES,
  FILE_SMALL_CLASSES,
  FILE_SUBJECT_CLASSES,
} from '../constants/file-request.constants';
import { FILE_LOOSE_TERM_SET } from '../constants/file-terms.constants';
import type { FileReading, FileToken, FileTokenKind } from '../types/file-lexicon.types';
import type { FileFormatMention } from '../types/file-understanding.types';
import { followsAny } from './file-text.utility';
import { hasKind, isMarked, neighbour, nextToFileWord, wordOf } from './file-token.utility';

function indexesOf({ tokens }: FileReading, ...kinds: FileTokenKind[]): number[] {
  return tokens.flatMap((token, index) => (kinds.includes(token.kind) ? [index] : []));
}

/** Behind "about", or before "について": part of what the text is about. */
export function isInSubject(reading: FileReading, index: number): boolean {
  return (
    indexesOf(reading, 'about').some((at) => at < index) ||
    indexesOf(reading, 'aboutAfter').some((at) => at > index)
  );
}

/** Every token between the two describes the second: "a monthly sales report". */
function describes(reading: FileReading, from: number, to: number): boolean {
  return (
    to > from &&
    reading.tokens.slice(from, to).every((token) => FILE_DESCRIBING_CLASSES.has(token.kind))
  );
}

/** A document asked for by its kind ("a letter"), not one that is there ("the letter"). */
function newWork(reading: FileReading): number | undefined {
  return indexesOf(reading, 'work').find((index) => {
    let first = index;
    while (describes(reading, first - 1, index) && first > 0) first -= 1;
    return first === 0 || !FILE_EXISTING_CLASSES.has(reading.tokens.at(first - 1)?.kind ?? 'break');
  });
}

/** "Make a household excel". "The boss wants an excel" has the same order and is only news. */
function makesWhatItNames(reading: FileReading): boolean {
  return reading.order.formatLast && hasKind(reading, 'make');
}

/** Where the last format or document of the message stands: in "家計簿のエクセル作って" at "エクセル". */
function lastNamed(reading: FileReading): number {
  return indexesOf(reading, 'format', 'work').at(-1) ?? -1;
}

/** "a resignation letter pdf": only what describes the document stands between it and the format. */
function followsItsWork(reading: FileReading, at: number): boolean {
  return neighbour(reading, at, -1, FILE_BETWEEN_WORK_CLASSES)?.kind === 'work';
}

/** "word履歷", "家計簿 エクセル": the languages in which a format describes, or ends, its phrase. */
function namesItsWork(reading: FileReading, at: number): boolean {
  const { formatLast } = reading.order;
  return (
    followsItsWork(reading, at) ||
    (formatLast && neighbour(reading, at, 1, FILE_SMALL_CLASSES)?.kind === 'work')
  );
}

/** An unknown word is fine only where a subject belongs. Anywhere else the message says more. */
function everyWordHasAPlace(reading: FileReading, work: number | undefined): boolean {
  const contents = indexesOf(reading, 'contents');
  return reading.tokens.every((token, index) => {
    if (token.kind === 'code') {
      const before = neighbour(reading, index, -1)?.kind;
      return isInSubject(reading, index) && before !== 'into' && before !== 'contents';
    }
    if (token.kind !== 'unknown' || isInSubject(reading, index)) return true;
    if (contents.some((at) => at < index)) return true;
    if (makesWhatItNames(reading) && index < lastNamed(reading)) return true;
    return work !== undefined && (index > work || describes(reading, index, work));
  });
}

/** The format is the file to make: not the subject, not a part of another noun ("csv parser"). */
function isTheProduct(reading: FileReading, mention: FileFormatMention): boolean {
  const { tokens, text, order } = reading;
  const at = tokens.findIndex((token) => token.start === mention.start);
  const before = neighbour(reading, at, -1, FILE_SMALL_CLASSES)?.kind;
  if (before !== undefined && FILE_BEFORE_SUBJECT_CLASSES.has(before)) return false;
  if (neighbour(reading, at, 1, FILE_SMALL_CLASSES)?.kind === 'aboutAfter') return false;
  const direct = neighbour(reading, at, -1)?.kind;
  if (direct !== undefined && FILE_EXISTING_CLASSES.has(direct)) return false;
  if (followsAny(text, mention.start, FILE_DEMONSTRATIVES)) return false;
  const next = neighbour(reading, at, 1, FILE_AROUND_FORMAT_CLASSES)?.kind;
  // "таблицу excel расходов": the words after the format still describe the document before it.
  if (next === 'code' || (next === 'unknown' && !(order.nounFirst && direct === 'work'))) {
    return false;
  }
  const ofItsWork = namesItsWork(reading, at);
  const marked = isMarked(reading, mention);
  if (mention.soft && !marked && !ofItsWork && !nextToFileWord(reading, mention)) return false;
  const last = neighbour(reading, at, -1, FILE_AROUND_FORMAT_CLASSES)?.kind;
  const joined =
    marked || ofItsWork || order.formatLast || (order.nounLast && isInSubject(reading, at));
  return joined || (last !== 'unknown' && last !== 'code');
}

/** The order comes first or last, or stands at the format or the document. Not inside a story. */
function isAnOrder(reading: FileReading, verbs: readonly number[], product: number): boolean {
  const { tokens } = reading;
  const loud = tokens.flatMap(({ kind }, index) =>
    FILE_QUIET_CLASSES.has(kind) || kind === 'break' || kind === 'pointer' ? [] : [index],
  );
  const places = new Set([loud[0], loud.at(-1), product - 1, product + 1]);
  return verbs.some((index) => places.has(index));
}

/** "I make a pdf about it every week", "I want to make a pdf about it": the user does it. */
function userMakesIt(reading: FileReading): boolean {
  if (hasKind(reading, 'modal')) return false;
  const between: ReadonlySet<string> = new Set(['small', 'into', 'self', 'contents']);
  return indexesOf(reading, 'make').some((index) => {
    const direct = neighbour(reading, index, -1, new Set(['small']))?.kind;
    const before = neighbour(reading, index, -1, between)?.kind;
    return direct === 'self' || before === 'want';
  });
}

/** Something to write about: behind "about", around "について", or named with the document. */
function hasSubject(
  reading: FileReading,
  product: number,
  work: number | undefined,
  verb: (...kinds: FileTokenKind[]) => boolean,
  hasContext: boolean,
): boolean {
  const { tokens, order } = reading;
  const content = (keep: (index: number) => boolean): boolean =>
    tokens.some(({ kind }, at) => at !== product && FILE_SUBJECT_CLASSES.has(kind) && keep(at));
  const about = indexesOf(reading, 'about')[0];
  const aboutAfter = indexesOf(reading, 'aboutAfter').at(-1);
  const isSoft = FILE_LOOSE_TERM_SET.has(wordOf(reading, tokens.at(product) as FileToken));
  const asks = verb('make', 'want') || (!isSoft && verb('give'));
  const named =
    (about !== undefined && content((at) => at > about) && (product < about || order.nounLast)) ||
    (aboutAfter !== undefined && content((at) => at < aboutAfter));
  if (named && asks) return true;
  if (!verb('make', 'want')) return false;
  const topic = about !== undefined && content((at) => at > about);
  // "Make me an invoice in word" is enough at the start of a chat; later it may mean the last answer.
  const saysWhich = hasKind(reading, 'unknown') || indexesOf(reading, 'work').length > 1;
  if (work !== undefined && (topic || saysWhich || !hasContext)) return true;
  if (makesWhatItNames(reading) && !hasContext && content((at) => at < product)) return true;
  const contents = indexesOf(reading, 'contents')[0];
  // "with a bigger font" is about the last answer when there is one: a guess, so no file.
  return (
    !hasContext && contents !== undefined && product < contents && content((at) => at > contents)
  );
}

/**
 * A message that asks for new content in a file and says what about: "make a pdf about sleep",
 * "write a resignation letter in word". Null = not clearly that, and the turn stays in chat.
 */
export function readNewContent(reading: FileReading, hasContext: boolean): FileFormat | null {
  if (hasKind(reading, 'change', 'smaller', 'answer') && !hasKind(reading, 'make')) return null;
  if (FILE_QUESTION_MARK.test(reading.text) && !hasKind(reading, 'modal', 'want')) return null;
  const verbs = indexesOf(reading, 'make', 'want', 'give');
  const work = newWork(reading);
  if (verbs.length === 0 || userMakesIt(reading) || !everyWordHasAPlace(reading, work)) return null;
  const products = reading.mentions.filter((mention) => isTheProduct(reading, mention));
  const format = products[0]?.format;
  if (format === undefined || products.some((mention) => mention.format !== format)) return null;
  if (FILE_NEVER_NEW_FORMATS.has(format)) return null;
  const mention = products[0] as FileFormatMention;
  const inline = FILE_INLINE_FORMATS.has(format) || wordOfMention(reading, mention) === 'text';
  if (inline && !nextToFileWord(reading, mention)) return null;
  const at = reading.tokens.findIndex((token) => token.start === mention.start);
  const verb = (...kinds: FileTokenKind[]): boolean => hasKind(reading, ...kinds);
  return isAnOrder(reading, verbs, at) && hasSubject(reading, at, work, verb, hasContext)
    ? format
    : null;
}

function wordOfMention({ text }: FileReading, mention: FileFormatMention): string {
  return text.slice(mention.start, mention.end);
}
