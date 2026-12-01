import {
  SIGNIFICANT_TOKEN_MIN_LENGTH,
  SIGNIFICANT_TOKEN_STOPWORDS,
} from '../../../common/constants/research-engine.constants';
import {
  ANY_DECIMAL_DIGIT_PATTERN,
  DECIMAL_DIGIT_ZEROS,
  SENTENCE_END_PATTERN,
  TEXT_DASH_PATTERN,
  TEXT_DOUBLE_QUOTE_PATTERN,
  TEXT_NOISE_PATTERN,
  TEXT_SINGLE_QUOTE_PATTERN,
  TEXT_WHITESPACE_PATTERN,
  UNSPACED_SCRIPT_PATTERN,
  WORD_PATTERN,
} from '../constants/text.constants';
import {
  CLAIM_BOUND_PHRASES,
  CLAIM_FUNCTION_WORDS,
  CLAIM_PLURAL_PATTERN,
  CLAIM_REFUTATION_PHRASES,
  CLAIM_REFUTATION_WORDS,
  MARKDOWN_EMPHASIS_PATTERN,
  MARKDOWN_FOOTNOTE_PATTERN,
  MARKDOWN_IMAGE_PATTERN,
  MARKDOWN_LINE_PREFIX_PATTERN,
  MARKDOWN_LINK_PATTERN,
} from '../constants/claim-wording.constants';
import { NUMBER_SCALE_WORDS, UNIT_ALIASES } from '../constants/number.constants';

const wordSegmenter = new Intl.Segmenter('und', { granularity: 'word' });

/** Every Unicode decimal digit as its ASCII digit (Arabic-Indic, Devanagari, Thai, full width). */
export function foldDigits(text: string): string {
  return text.replaceAll(ANY_DECIMAL_DIGIT_PATTERN, (digit) => {
    const code = digit.codePointAt(0) ?? 0;
    const zero = DECIMAL_DIGIT_ZEROS.find((start) => code >= start && code <= start + 9);
    return zero === undefined ? digit : String(code - zero);
  });
}

/**
 * One spelling for comparing two texts: lower case, no harakat or invisible marks,
 * one quote and dash style, folded Arabic letter variants, single spaces.
 */
export function normaliseText(text: string): string {
  return foldDigits(text.normalize('NFKC'))
    .replaceAll(TEXT_NOISE_PATTERN, '')
    .toLowerCase()
    .replaceAll(/[\u0622\u0623\u0625]/gu, '\u0627')
    .replaceAll('\u0649', '\u064A')
    .replaceAll(TEXT_DOUBLE_QUOTE_PATTERN, '"')
    .replaceAll(TEXT_SINGLE_QUOTE_PATTERN, "'")
    .replaceAll(TEXT_DASH_PATTERN, '-')
    .replaceAll(TEXT_WHITESPACE_PATTERN, ' ')
    .trim();
}

/** The words of an already normalised text; unspaced scripts are segmented. */
export function wordsOf(text: string): string[] {
  const words: string[] = [];
  for (const match of text.matchAll(WORD_PATTERN)) {
    const run = match[0];
    if (!UNSPACED_SCRIPT_PATTERN.test(run)) {
      words.push(run);
      continue;
    }
    for (const part of wordSegmenter.segment(run)) {
      if (part.isWordLike === true) {
        words.push(part.segment);
      }
    }
  }
  return words;
}

/** Topic words of a text: no filler, no bare numbers, no very short words. */
export function topicTokensOf(text: string): Set<string> {
  const tokens = new Set<string>();
  for (const word of wordsOf(normaliseText(text))) {
    const minimum = UNSPACED_SCRIPT_PATTERN.test(word) ? 2 : SIGNIFICANT_TOKEN_MIN_LENGTH;
    if (
      [...word].length >= minimum &&
      !SIGNIFICANT_TOKEN_STOPWORDS.has(word) &&
      !/^\d+$/u.test(word)
    ) {
      tokens.add(word);
    }
  }
  return tokens;
}

/** The words a reader sees: images dropped, links as their text, no emphasis or line markers. */
export function readableText(text: string): string {
  return text
    .replaceAll(MARKDOWN_IMAGE_PATTERN, ' ')
    .replaceAll(MARKDOWN_FOOTNOTE_PATTERN, '')
    .replaceAll(MARKDOWN_LINK_PATTERN, '$1')
    .replaceAll(MARKDOWN_EMPHASIS_PATTERN, '')
    .replaceAll(MARKDOWN_LINE_PREFIX_PATTERN, '');
}

/**
 * Whether a sentence states a bound ("more than 16 hours") rather than a measure.
 * Whole words only: "mais de" is not inside the French "désormais des". An Arabic
 * "و" (and) may be joined to the first word.
 */
export function hasBoundWording(sentence: string): boolean {
  const words = ` ${wordsOf(normaliseText(sentence)).join(' ')} `;
  return CLAIM_BOUND_PHRASES.some(
    (phrase) => words.includes(` ${phrase} `) || words.includes(` و${phrase} `),
  );
}

/** Whether a sentence denies something or calls it a myth. */
export function hasRefutationWording(sentence: string): boolean {
  const normalised = normaliseText(sentence);
  return (
    wordsOf(normalised).some((word) => CLAIM_REFUTATION_WORDS.has(word)) ||
    CLAIM_REFUTATION_PHRASES.some((phrase) => normalised.includes(phrase))
  );
}

/** Topic words two claim sentences are matched on: units, scales and function words left out. */
export function claimTokensOf(text: string): Set<string> {
  return new Set(
    [...topicTokensOf(text)]
      .filter(
        (word) =>
          !CLAIM_FUNCTION_WORDS.has(word) &&
          !UNIT_ALIASES.has(word) &&
          !NUMBER_SCALE_WORDS.has(word),
      )
      .map((word) => (CLAIM_PLURAL_PATTERN.test(word) ? word.slice(0, -1) : word)),
  );
}

/** Sentences of a page, trimmed, verbatim (never re-spelled: they are quoted). */
export function sentencesOf(text: string): string[] {
  return text
    .split(SENTENCE_END_PATTERN)
    .map((sentence) => sentence.trim())
    .filter((sentence) => sentence.length > 0);
}
