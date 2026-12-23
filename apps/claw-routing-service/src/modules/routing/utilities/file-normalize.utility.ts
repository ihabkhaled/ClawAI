import {
  FILE_CORRECTION,
  FILE_EASTERN_DIGITS,
  FILE_FOLDABLE_LETTERS,
  FILE_FRANCO_GHAIN,
  FILE_IGNORED_MARKS,
  FILE_JOINERS,
  FILE_LATIN_DIACRITICS,
  FILE_LATIN_WORDS,
  FILE_LETTER_FOLDS,
  FILE_SWAPPABLE_NAMES,
} from '../constants/file-text.constants';

/** One spelling for matching: width, case, diacritics, Arabic letter variants and digits. */
export function normalizeFileText(text: string): string {
  return text
    .normalize('NFKC')
    .replaceAll(FILE_IGNORED_MARKS, '')
    .replaceAll(FILE_JOINERS, ' ')
    .toLowerCase()
    .replaceAll(FILE_FRANCO_GHAIN, 'gh')
    .normalize('NFD')
    .replaceAll(FILE_LATIN_DIACRITICS, '')
    .normalize('NFC')
    .replaceAll(FILE_FOLDABLE_LETTERS, (letter) => FILE_LETTER_FOLDS.get(letter) ?? letter)
    .replaceAll(FILE_EASTERN_DIGITS, (digit) => String((digit.codePointAt(0) ?? 0) % 16));
}

/** The request after a "no" that only turns down the last file. Takes normalised text. */
export function withoutCorrection(text: string): string {
  return text.replace(FILE_CORRECTION, '');
}

const SWAPPED_NAMES: ReadonlyMap<string, string> = new Map(
  FILE_SWAPPABLE_NAMES.flatMap((name) =>
    [...name]
      .slice(1)
      .map((letter, index): [string, string] => [
        name.slice(0, index) + letter + name.charAt(index) + name.slice(index + 2),
        name,
      ]),
  ),
);

/** A format name with two neighbouring letters swapped, put right. The length stays the same. */
export function readsAsTyped(text: string): string {
  return text.replaceAll(FILE_LATIN_WORDS, (word) => SWAPPED_NAMES.get(word) ?? word);
}
