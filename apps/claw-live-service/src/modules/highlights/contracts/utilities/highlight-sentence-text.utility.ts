// A transcript chunk's text cut into pieces at its punctuation. Speech is untrusted: the length is
// cut first and every character is read at most twice.

import {
  HIGHLIGHT_ABBREVIATION_MAX_CHARS,
  HIGHLIGHT_ABBREVIATIONS,
  HIGHLIGHT_CLAUSE_MARKS,
  HIGHLIGHT_CLOSING_MARKS,
  HIGHLIGHT_LETTER_OR_DIGIT_PATTERN,
  HIGHLIGHT_LETTER_PATTERN,
  HIGHLIGHT_SENTENCE_MARKS,
  HIGHLIGHT_SENTENCE_TEXT_MAX_CHARS,
  HIGHLIGHT_UNSPACED_MARKS,
} from '../constants/highlight-sentence.constants';
import { HighlightTextEnding } from '../enums/highlight-text-ending.enum';
import type { HighlightTextUnit } from '../types/highlight-speech.types';

export function highlightTextWeight(text: string): number {
  let weight = 0;
  for (const character of text) {
    if (HIGHLIGHT_LETTER_OR_DIGIT_PATTERN.test(character)) weight += 1;
  }
  return weight;
}

function isMark(character: string): boolean {
  return HIGHLIGHT_SENTENCE_MARKS.has(character) || HIGHLIGHT_CLAUSE_MARKS.has(character);
}

/** True when the full stop at `at` belongs to a title ("Dr.") or an initial ("J.", "U.S."). */
function closesAbbreviation(characters: readonly string[], at: number): boolean {
  if (characters.at(at) !== '.') return false;
  let word = '';
  // One character more than the longest abbreviation tells a longer word apart.
  for (let back = at - 1; back >= 0 && word.length <= HIGHLIGHT_ABBREVIATION_MAX_CHARS; back -= 1) {
    const character = characters.at(back) ?? '';
    if (!HIGHLIGHT_LETTER_PATTERN.test(character)) break;
    word = `${character}${word}`;
  }
  const initial = word.length === 1 && word !== 'I' && word !== word.toLowerCase();
  return initial || HIGHLIGHT_ABBREVIATIONS.has(word.toLowerCase());
}

/** The run of marks and closing quotes that starts at `at`: where it ends and what it ends. */
function markRun(
  characters: readonly string[],
  at: number,
): { end: number; ending: HighlightTextEnding; unspaced: boolean } {
  let end = at;
  let ending = HighlightTextEnding.CLAUSE;
  let unspaced = false;
  while (end < characters.length) {
    const character = characters.at(end) ?? '';
    if (!isMark(character) && !HIGHLIGHT_CLOSING_MARKS.has(character)) break;
    if (HIGHLIGHT_SENTENCE_MARKS.has(character)) ending = HighlightTextEnding.SENTENCE;
    unspaced ||= HIGHLIGHT_UNSPACED_MARKS.has(character);
    end += 1;
  }
  return { end, ending, unspaced };
}

/** A piece without a letter or digit (a stray mark) belongs to the one before it. */
function addUnit(units: HighlightTextUnit[], text: string, ending: HighlightTextEnding): void {
  const weight = highlightTextWeight(text);
  const previous = units.at(-1);
  if (weight > 0) {
    units.push({ text, weight, ending });
  } else if (previous !== undefined) {
    previous.text += text;
    if (ending === HighlightTextEnding.SENTENCE) previous.ending = ending;
  }
}

/**
 * The pieces of a text, each ending where the speaker may stop. Joined, they give the text back. A
 * mark counts only before a space, the end or in a script written without spaces, so "3.5" and
 * "1,000" stay whole.
 */
export function highlightTextUnits(text: string): HighlightTextUnit[] {
  const characters = [...text.slice(0, HIGHLIGHT_SENTENCE_TEXT_MAX_CHARS)];
  const units: HighlightTextUnit[] = [];
  let from = 0;
  let at = 0;
  while (at < characters.length) {
    if (!isMark(characters.at(at) ?? '')) {
      at += 1;
      continue;
    }
    const run = markRun(characters, at);
    const next = characters.at(run.end);
    const stops = next === undefined || run.unspaced || next.trim() === '';
    if (stops && (next === undefined || !closesAbbreviation(characters, at))) {
      addUnit(units, characters.slice(from, run.end).join(''), run.ending);
      from = run.end;
    }
    at = run.end;
  }
  const rest = characters.slice(from).join('');
  if (rest !== '') addUnit(units, rest, HighlightTextEnding.NONE);
  return units;
}
