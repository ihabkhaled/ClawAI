import { type FileFormat, resolveFileFormat } from '@claw/shared-types';

import { ARCHIVE_UNSPACED_SCRIPT_PATTERN } from '../../chat-messages/constants/archive-password.constants';
import { ANSWER_LOOKUP, LONGEST_ANSWER_WORD } from '../constants/answer-lookup.constants';
import { ANSWER_MAX_CHARS } from '../constants/file-confirm.constants';
import { AnswerWord } from '../enums/answer-word.enum';
import type { ShortAnswer } from '../types/file-answer.types';
import { answerText } from './answer-text.utility';

/** A file type as people say it: "word", "وورد". */
export function spokenFormatOf(word: string): FileFormat | null {
  return ANSWER_LOOKUP.formats.get(word) ?? null;
}

/**
 * The message as a short answer, or null when any word of it is unknown: it then says something no
 * list can settle, and routing reads it.
 */
export function readShortAnswer(message: string): ShortAnswer | null {
  if (message.length > ANSWER_MAX_CHARS) {
    return null;
  }
  const text = answerText(message);
  const words = new Set<AnswerWord>();
  const formats: FileFormat[] = [];
  const positions: number[] = [];
  let at = 0;
  while (at < text.length) {
    if (text.charAt(at) === ' ') {
      at += 1;
      continue;
    }
    const word = wordAt(text, at);
    if (word === null) {
      return null;
    }
    const format = ANSWER_LOOKUP.formats.get(word) ?? resolveFileFormat(word);
    const position =
      ANSWER_LOOKUP.ordinals.get(word) ?? (/^[1-9]\d?$/u.test(word) ? Number(word) : undefined);
    if (format !== null) {
      formats.push(format);
    } else if (position !== undefined) {
      positions.push(position);
    }
    words.add(ANSWER_LOOKUP.vocabulary.get(word) ?? AnswerWord.FILLER);
    at += word.length;
  }
  return { words, formats, positions };
}

/** The longest known word or phrase that starts here and ends where a word ends. */
function wordAt(text: string, at: number): string | null {
  for (let length = Math.min(LONGEST_ANSWER_WORD, text.length - at); length > 0; length -= 1) {
    const word = text.slice(at, at + length);
    if (isKnown(word) && endsAWord(text, at + length)) {
      return word;
    }
  }
  return null;
}

function isKnown(word: string): boolean {
  return (
    ANSWER_LOOKUP.vocabulary.has(word) ||
    ANSWER_LOOKUP.frame.has(word) ||
    ANSWER_LOOKUP.ordinals.has(word) ||
    ANSWER_LOOKUP.formats.has(word) ||
    resolveFileFormat(word) !== null ||
    /^[1-9]\d?$/u.test(word)
  );
}

function endsAWord(text: string, end: number): boolean {
  const next = text.charAt(end);
  const last = text.charAt(end - 1);
  return (
    !/[\p{L}\p{N}\p{M}]/u.test(next) ||
    (!/\p{M}/u.test(next) &&
      (ARCHIVE_UNSPACED_SCRIPT_PATTERN.test(next) || ARCHIVE_UNSPACED_SCRIPT_PATTERN.test(last)))
  );
}
