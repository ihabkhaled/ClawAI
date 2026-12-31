import { z } from 'zod';

const replySchema = z.object({ translation: z.string().min(1) });
const URL_PATTERN = /https?:\/\/[\w\-.~:/?#[\]@!$&'()*+,;=%]+/g;
const TRAILING_PUNCTUATION = /[.,;:!?'")\]]+$/g;
const CITATION_PATTERN = /\[\d{1,4}\]/g;
const DIGIT_GROUP_GAP = /(?<=\d)[.,\u066B\u066C\u00A0\u202F ](?=\d{3}(?!\d))/g;
const FIGURE_PATTERN = /\d{2,}/g;
// Arabic-Indic, Persian and Devanagari digits, each block starting at its zero.
const DIGIT_BLOCKS = [0x0660, 0x06f0, 0x0966];

/** Parts of at most `maxChars`, cut between paragraphs; only a paragraph longer than a part is cut inside. */
export function splitForTranslation(markdown: string, maxChars: number): string[] {
  const parts: string[] = [];
  let current = '';
  for (const paragraph of markdown.split('\n\n')) {
    const joined = current === '' ? paragraph : `${current}\n\n${paragraph}`;
    if (joined.length <= maxChars) {
      current = joined;
      continue;
    }
    if (current !== '') {
      parts.push(current);
    }
    let rest = paragraph;
    while (rest.length > maxChars) {
      parts.push(rest.slice(0, maxChars));
      rest = rest.slice(maxChars);
    }
    current = rest;
  }
  return current === '' ? parts : [...parts, current];
}

const asciiDigits = (text: string): string =>
  text.replaceAll(/\p{Nd}/gu, (digit) => {
    const code = digit.codePointAt(0) ?? 0;
    const zero = DIGIT_BLOCKS.find((start) => code >= start && code <= start + 9);
    return zero === undefined ? digit : String(code - zero);
  });

const sortedMatches = (text: string, pattern: RegExp): string =>
  (text.match(pattern) ?? [])
    .map((match) => match.replaceAll(TRAILING_PUNCTUATION, ''))
    .sort()
    .join(' ');

const citationsOf = (text: string): string => (text.match(CITATION_PATTERN) ?? []).sort().join(' ');

const figuresOf = (text: string): string[] =>
  text.replaceAll(URL_PATTERN, ' ').replaceAll(DIGIT_GROUP_GAP, '').match(FIGURE_PATTERN) ?? [];

/**
 * A translation is kept only when the links and citation numbers are exactly the source's (none lost, none added,
 * so a hostile report cannot make the model plant one) and every figure of two digits or more is still there.
 */
export function preservesFacts(source: string, translated: string): boolean {
  const from = asciiDigits(source);
  const to = asciiDigits(translated);
  if (sortedMatches(from, URL_PATTERN) !== sortedMatches(to, URL_PATTERN)) {
    return false;
  }
  if (citationsOf(from) !== citationsOf(to)) {
    return false;
  }
  const kept = new Set(figuresOf(to));
  return figuresOf(from).every((figure) => kept.has(figure));
}

/** The translation inside the model's JSON answer; null when it gave anything else. */
export function translationOf(content: string | null): string | null {
  if (content === null) {
    return null;
  }
  try {
    const parsed = replySchema.safeParse(JSON.parse(content));
    return parsed.success ? parsed.data.translation : null;
  } catch {
    return null;
  }
}
