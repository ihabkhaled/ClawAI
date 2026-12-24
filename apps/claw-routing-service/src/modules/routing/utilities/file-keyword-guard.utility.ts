import { FileFormat } from '@claw/shared-types';
import { FILE_URL_IN_TEXT } from '../constants/file-fallback.constants';
import { FILE_LEXICONS } from '../constants/file-lexicon.constants';
import {
  FILE_BEFORE_CONTAINER_CLASSES,
  FILE_CLOSING_CLASSES,
  FILE_DESCRIBING_CLASSES,
  FILE_EXISTING_CLASSES,
  FILE_GUARD_MAX_CHARS,
  FILE_LISTED_FORMAT_CLASSES,
  FILE_NAMED_FILE_CLASSES,
  FILE_SMALL_CLASSES,
} from '../constants/file-request.constants';
import type { FileReading } from '../types/file-lexicon.types';
import type { FileFormatMention } from '../types/file-understanding.types';
import { readTokens } from './file-lexicon.utility';
import { isInSubject } from './file-new-content.utility';
import { findFormatMentions } from './file-text.utility';
import { hasKind, isMarked, neighbour, nextToFileWord } from './file-token.utility';

function unknownChars({ tokens }: FileReading): number {
  return tokens
    .filter((token) => token.kind === 'unknown')
    .reduce((total, token) => total + token.end - token.start, 0);
}

/** The message in the language that knows most of its words: "program" is code in some only. */
function likeliestReading(text: string): FileReading {
  const mentions = findFormatMentions(text);
  const readings = FILE_LEXICONS.map((lexicon) => readTokens(text, mentions, lexicon));
  return readings.reduce((best, next) => (unknownChars(next) < unknownChars(best) ? next : best));
}

/** "an excel with formulas", "a pdf brochure for my app": what goes into the file. */
function isFileContent(reading: FileReading, index: number): boolean {
  const { tokens } = reading;
  const joined = tokens.findIndex(({ kind }) => kind === 'contents');
  return (
    joined !== -1 &&
    joined < index &&
    neighbour(reading, joined, -1, FILE_NAMED_FILE_CLASSES)?.kind === 'format' &&
    !tokens.slice(joined, index).some(({ kind }) => kind === 'into')
  );
}

/** "a website launch plan": the word describes a document. */
function describesWork(reading: FileReading, index: number): boolean {
  return neighbour(reading, index, 1, FILE_DESCRIBING_CLASSES)?.kind === 'work';
}

/** "a portfolio website as a zip": the usual way to hand over a whole project. */
function isPackedProject({ tokens, mentions }: FileReading): boolean {
  return mentions.some(({ format, start }) => {
    const after = tokens.slice(tokens.findIndex((token) => token.start === start) + 1);
    return format === FileFormat.ZIP && after.every(({ kind }) => FILE_CLOSING_CLASSES.has(kind));
  });
}

/** "export the code as a zip", "a python file": the code is there, or is itself the file. */
function isCodeToDeliver(reading: FileReading, index: number): boolean {
  if (neighbour(reading, index, 1)?.kind === 'file' || isPackedProject(reading)) return true;
  if (isFileContent(reading, index)) return true;
  const { mentions } = reading;
  const isTarget =
    mentions.length === 0 ||
    mentions.some((mention) => isMarked(reading, mention) || nextToFileWord(reading, mention));
  if (!isTarget) return false;
  if (describesWork(reading, index)) return true;
  // "add an export to this script" changes the script.
  const behindIt = neighbour(reading, index, -1, FILE_BEFORE_CONTAINER_CLASSES)?.kind;
  return (
    behindIt !== 'into' && FILE_EXISTING_CLASSES.has(neighbour(reading, index, -1)?.kind ?? '')
  );
}

function asksForCode(reading: FileReading): boolean {
  return reading.tokens.some(
    ({ kind }, index) =>
      kind === 'code' && !isInSubject(reading, index) && !isCodeToDeliver(reading, index),
  );
}

/** "the names in the pdf", "a poem about a zip": the format is where to look, or the topic. */
function isTalkedAbout(reading: FileReading, { start }: FileFormatMention): boolean {
  const at = reading.tokens.findIndex((token) => token.start === start);
  const container = neighbour(reading, at, -1, FILE_BEFORE_CONTAINER_CLASSES)?.kind;
  const isInside =
    FILE_EXISTING_CLASSES.has(neighbour(reading, at, -1)?.kind ?? '') &&
    (container === 'into' || container === 'contents');
  return isInside || neighbour(reading, at, -1, FILE_LISTED_FORMAT_CLASSES)?.kind === 'about';
}

function onlyTalksAboutFiles(reading: FileReading): boolean {
  const { mentions } = reading;
  return (
    mentions.length > 0 &&
    hasKind(reading, 'unknown', 'work') &&
    mentions.every((mention) => isTalkedAbout(reading, mention))
  );
}

/**
 * What the keyword detector cannot see: the format is part of a coding request, or names the file the
 * question is about. Reads the first part of a long message only.
 */
export function isOrdinaryChat(text: string): boolean {
  const reading = likeliestReading(
    text.slice(0, FILE_GUARD_MAX_CHARS).replaceAll(FILE_URL_IN_TEXT, ' '),
  );
  return asksForCode(reading) || onlyTalksAboutFiles(reading);
}

/** "xlsx budget tracker", "csv of 5 planets": what follows the format is what goes into the file. */
export function describesItsContent(text: string): boolean {
  const reading = likeliestReading(text.slice(0, FILE_GUARD_MAX_CHARS));
  const next = neighbour(reading, 0, 1, FILE_SMALL_CLASSES)?.kind ?? '';
  return (
    ['break', 'about', 'contents'].includes(next) ||
    hasKind(reading, 'work') ||
    !hasKind(reading, 'unknown')
  );
}
