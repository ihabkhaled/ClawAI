import { FILE_DEMONSTRATIVES } from '../constants/file-fallback.constants';
import {
  FILE_BETWEEN_CLASSES,
  FILE_EXISTING_CLASSES,
  FILE_HOW_WORDS,
  FILE_ORDER_KINDS,
  FILE_PURPOSE_WORDS,
  FILE_SMALL_AND_POINTER_CLASSES,
  FILE_THING_CLASSES,
  FILE_VERB_CLASSES,
  FILE_VERB_KINDS,
} from '../constants/file-request.constants';
import type { FileBareRequest, FileReading, FileToken } from '../types/file-lexicon.types';
import type { FileFormatMention } from '../types/file-understanding.types';
import { followsAny, targetFormat } from './file-text.utility';
import { hasKind, isMarked, neighbour, nextToFileWord, wordOf } from './file-token.utility';

function isOrder(token: FileToken | undefined): boolean {
  return token !== undefined && FILE_ORDER_KINDS.some((kind) => kind === token.kind);
}

/** "of my answer", "about this", "from word": a link to something that is there, not a subject. */
function linksToAThing(reading: FileReading, index: number, step: -1 | 1): boolean {
  const kind = neighbour(reading, index, step, FILE_BETWEEN_CLASSES)?.kind ?? '';
  return FILE_THING_CLASSES.has(kind) || (kind === 'format' && step === 1);
}

function pointsAt(reading: FileReading, index: number): boolean {
  const before = neighbour(reading, index, -1)?.kind ?? '';
  return FILE_EXISTING_CLASSES.has(before);
}

/** "the report", "my cv" and "report to pdf" name what is there; "make a report" asks for one. */
function namesExistingWork(reading: FileReading, index: number): boolean {
  return pointsAt(reading, index) || !hasKind(reading, 'make');
}

/** "make a logo as png": the picture may be one that does not exist yet. */
function maybeNewMedia(reading: FileReading): boolean {
  return (
    hasKind(reading, 'make') &&
    reading.tokens.some(({ kind }, index) => kind === 'media' && !pointsAt(reading, index))
  );
}

/** "I send it as pdf" tells; "can I send it as pdf" and "I want it as pdf" ask. */
function tells(reading: FileReading, index: number): boolean {
  const next = neighbour(reading, index, 1, new Set(['small', 'pointer', 'definite']));
  return (
    !hasKind(reading, 'modal', 'want') && (isOrder(next) || !hasKind(reading, ...FILE_ORDER_KINDS))
  );
}

/** "Make it smaller for WhatsApp": the word for "for", or what stands behind it. */
function saysThePurpose(reading: FileReading, index: number): boolean {
  const isPurpose = (token: FileToken): boolean =>
    token.kind === 'contents' && FILE_PURPOSE_WORDS.has(wordOf(reading, token));
  return hasKind(reading, 'smaller') && reading.tokens.slice(0, index + 1).some(isPurpose);
}

/** Whether one word of the message leaves it a bare request. */
function fits(reading: FileReading, token: FileToken, index: number): boolean {
  switch (token.kind) {
    case 'unknown':
      return saysThePurpose(reading, index);
    case 'code':
    case 'shape':
      return false;
    case 'about':
      return linksToAThing(reading, index, 1);
    case 'contents':
      // "maak er een pdf van": nothing follows, so it names no subject.
      return (
        index === reading.tokens.length - 1 ||
        linksToAThing(reading, index, 1) ||
        saysThePurpose(reading, index)
      );
    case 'aboutAfter':
      return linksToAThing(reading, index, -1);
    case 'work':
      return namesExistingWork(reading, index);
    case 'self':
      return !tells(reading, index);
    case 'into':
      // "¿cómo lo paso a pdf?" asks how; "como pdf" asks for one.
      return !(
        FILE_HOW_WORDS.has(wordOf(reading, token)) &&
        FILE_VERB_CLASSES.has(
          neighbour(reading, index, 1, FILE_SMALL_AND_POINTER_CLASSES)?.kind ?? '',
        )
      );
    default:
      return true;
  }
}

/** "nice pdf" is a remark, "my pdf" and "send this pdf" name a file: none of them asks for one. */
function namesAFile(reading: FileReading, mention: FileFormatMention): boolean {
  const { text } = reading;
  const at = reading.tokens.findIndex((token) => token.start === mention.start);
  const before = neighbour(reading, at, -1);
  if (hasKind(reading, 'nice') && !hasKind(reading, ...FILE_VERB_KINDS)) return true;
  if (isMarked(reading, mention)) return false;
  if (before?.kind === 'possessive') return true;
  return (
    followsAny(text, mention.start, FILE_DEMONSTRATIVES) && !hasKind(reading, 'make', 'change')
  );
}

/** "Give me word" asks for a document. "Send text" may mean words in the chat; "make it text" does not. */
function asksForSoftWord(reading: FileReading, { start, end }: FileFormatMention): boolean {
  return reading.text.slice(start, end) === 'text'
    ? hasKind(reading, 'change')
    : hasKind(reading, ...FILE_VERB_KINDS);
}

function smallerRequest(reading: FileReading): FileBareRequest | null {
  const asks = hasKind(reading, 'smaller') && !hasKind(reading, 'work', 'answer', 'nice');
  return asks
    ? {
        format: null,
        download: true,
        loose: false,
        needsFile: true,
        maybeNew: false,
        needsAnswer: false,
      }
    : null;
}

/**
 * A message in which every word is known and none is a subject: "png please", "حولها pdf", "send it to
 * me as a word file", "smaller". Anything left over makes it something else.
 */
export function readBareRequest(reading: FileReading): FileBareRequest | null {
  const { tokens, mentions, text } = reading;
  if (!tokens.every((token, index) => fits(reading, token, index))) return null;
  if (mentions.length === 0) return smallerRequest(reading);
  if (hasKind(reading, 'smaller', 'amount')) return null;
  const format = targetFormat(text, mentions);
  const mention = [...mentions].reverse().find((candidate) => candidate.format === format);
  if (format === null || mention === undefined || namesAFile(reading, mention)) return null;
  const fileWord = nextToFileWord(reading, mention);
  const marked = isMarked(reading, mention);
  return {
    format,
    download: fileWord || hasKind(reading, 'change'),
    loose: mention.soft && !marked && !fileWord && !asksForSoftWord(reading, mention),
    needsFile:
      hasKind(reading, 'media') || (hasKind(reading, 'work') && hasKind(reading, 'possessive')),
    maybeNew: maybeNewMedia(reading),
    needsAnswer: hasKind(reading, 'answer', 'about', 'aboutAfter'),
  };
}
