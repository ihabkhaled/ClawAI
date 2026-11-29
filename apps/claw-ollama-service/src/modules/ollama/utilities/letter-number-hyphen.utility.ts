import {
  characterRunEnd,
  decimalRunEnd,
  isAsciiDigit,
  isLowerAsciiLetter,
} from './character-run.utility';

/**
 * `text.replaceAll(/([a-z]+)(\d+(?:\.\d+)?)/g, '$1-$2')`: a hyphen between a run of
 * lower-case letters and the number right after it ("qwen3" becomes "qwen-3",
 * "model2.1" becomes "model-2.1").
 *
 * The pattern retried a letter run from every letter inside it when no digit
 * followed the run, so a long run of letters cost the square of its length (1.2 s
 * at 64,000 letters, measured 2026-11-29). A letter run can only end one way, so
 * it is read once, and the number is read once after it.
 */
export function hyphenateLetterNumberRuns(text: string): string {
  const parts: string[] = [];
  let index = 0;
  while (index < text.length) {
    const letterEnd = characterRunEnd(text, index, isLowerAsciiLetter);
    if (letterEnd === index) {
      parts.push(text.charAt(index));
      index += 1;
    } else if (isAsciiDigit(text.charAt(letterEnd))) {
      const numberEnd = decimalRunEnd(text, letterEnd);
      parts.push(`${text.slice(index, letterEnd)}-${text.slice(letterEnd, numberEnd)}`);
      index = numberEnd;
    } else {
      parts.push(text.slice(index, letterEnd));
      index = letterEnd;
    }
  }
  return parts.join('');
}
