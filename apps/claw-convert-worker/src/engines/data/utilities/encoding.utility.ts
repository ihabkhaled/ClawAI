import chardet from 'chardet';
import iconv from 'iconv-lite';

import {
  ALPHABET_ENCODINGS,
  COMMON_CHARS,
  ENCODING_SAMPLE_BYTES,
  MISSPELT,
  PUNCTUATION,
  SCRIPTS,
  SURE_CONFIDENCE,
  WEAK_CONFIDENCE,
  WINDOWS_NAME,
  WORD,
} from '../encoding.constants';

/** Characters of a wrongly decoded word, or none for a word that could be one. */
function oddIn(word: string): number {
  const foreign = [...word].filter((char) => char > '\u007F').length;
  if (foreign === 0) {
    return 0;
  }
  const scripts = SCRIPTS.filter((script) => script.test(word)).length;
  // Letters with accents do not make up most of a Latin word.
  const isOverAccented =
    /\p{Script=Latin}/u.test(word) && word.length > 3 && foreign * 2 > word.length;
  const hasSign = /[^\p{L}\p{M}]/u.test(word);
  const isOdd =
    scripts !== 1 || hasSign || isOverAccented || MISSPELT.some((rule) => rule.test(word));
  return isOdd ? foreign : 0;
}

/** How many characters of the text cannot be right, if this is the encoding. */
function oddness(sample: Buffer, encoding: string): number {
  const text = iconv.decode(sample, encoding).replaceAll(PUNCTUATION, ' ');
  const words = text.match(WORD) ?? [];
  const [low, high, second] = COMMON_CHARS.get(encoding) ?? [0, 0xff, 0];
  // Half-width kana and lone Korean letters are real but rare.
  const rare = (text.match(/[\p{Script=Han}\p{Script=Hangul}\uFF66-\uFF9F]/gu) ?? []).filter(
    (char) => {
      const [lead = 0, next = 0] = iconv.encode(char, encoding);
      return lead < low || lead > high || next < second;
    },
  );
  return words.reduce((sum, word) => sum + oddIn(word), rare.length);
}

/** The parts of the file that are not plain ASCII, up to a size: nothing else tells encodings apart. */
function sampleOf(bytes: Buffer): Buffer {
  const parts: string[] = [];
  let size = 0;
  for (const [part] of bytes.toString('latin1').matchAll(/[\u0080-\u00FF][^\n]*/g)) {
    parts.push(part);
    size += part.length;
    if (size > ENCODING_SAMPLE_BYTES) {
      break;
    }
  }
  const text = parts.join('\n');
  let end = text.length;
  if (end > ENCODING_SAMPLE_BYTES) {
    end = ENCODING_SAMPLE_BYTES;
    // Cut after a sign that is never the second half of a two-byte character: a space, comma, line end.
    while (end > 0 && text.charCodeAt(end - 1) > 0x2f) {
      end -= 1;
    }
  }
  return Buffer.from(text.slice(0, end || ENCODING_SAMPLE_BYTES), 'latin1');
}

/**
 * The old code page of a file that is not UTF-8. The detector counts letter pairs, which a short table
 * does not have enough of; there, the reading with the fewest impossible words wins.
 */
export function legacyEncoding(bytes: Buffer): string | null {
  const guesses = chardet.analyse(bytes);
  const [best] = guesses;
  if (best !== undefined && best.confidence >= SURE_CONFIDENCE) {
    const name = best.name.toLowerCase();
    return iconv.encodingExists(name) ? (WINDOWS_NAME.get(name) ?? name) : null;
  }
  const confidence = new Map<string, number>();
  for (const guess of guesses) {
    const name = guess.name.toLowerCase();
    if (guess.confidence >= WEAK_CONFIDENCE) {
      confidence.set(WINDOWS_NAME.get(name) ?? name, guess.confidence);
    }
  }
  const sample = sampleOf(bytes);
  const rank = (names: readonly string[]): { name: string; odd: number; sure: number }[] =>
    names
      .map((name) => ({ name, odd: oddness(sample, name), sure: confidence.get(name) ?? 0 }))
      .sort((a, b) => a.odd - b.odd || b.sure - a.sure);
  const [alphabet] = rank(ALPHABET_ENCODINGS);
  const [asian] = rank([...COMMON_CHARS.keys()]);
  if (alphabet === undefined || asian === undefined) {
    return null;
  }
  return asian.odd < alphabet.odd ? asian.name : alphabet.name;
}
