import {
  HF_SIZE_WHITESPACE,
  HF_UNKNOWN_PARAMETER_BILLIONS,
  HF_UNKNOWN_PARAMETER_LABEL,
} from '../constants/hf-discovery.constants';
import type { HfParameterCountGuess, HfSizeToken } from '../types/hf-parameter-count.types';

function isDigit(character: string): boolean {
  return character.length === 1 && character >= '0' && character <= '9';
}

function digitRunEnd(text: string, start: number): number {
  let end = start;
  while (isDigit(text.charAt(end))) {
    end += 1;
  }
  return end;
}

/**
 * The first size a Hugging Face tag states (`7b`, `1.5B`, `70 B`): what
 * `/(\d+)\.?(\d*)\s*[Bb]/.exec(tag)` captured, found in one pass.
 *
 * Tags are fetched from Hugging Face with no length limit, and that pattern
 * re-read a digit run from every digit inside it with two flexible groups, which
 * is worse than quadratic: a 4,000-character run of digits took over 3 s
 * (measured 2026-11-29). A digit run can only end one way here (its dot and
 * fraction if a dot follows, then spaces, then the "B"), so each run is read
 * once, from its first digit.
 */
export function findHfSizeToken(tag: string): HfSizeToken | null {
  let index = 0;
  while (index < tag.length) {
    if (!isDigit(tag.charAt(index))) {
      index += 1;
      continue;
    }
    const wholeEnd = digitRunEnd(tag, index);
    let position = wholeEnd;
    let fraction = '';
    if (tag.charAt(wholeEnd) === '.') {
      position = digitRunEnd(tag, wholeEnd + 1);
      fraction = tag.slice(wholeEnd + 1, position);
    }
    while (position < tag.length && HF_SIZE_WHITESPACE.test(tag.charAt(position))) {
      position += 1;
    }
    const unit = tag.charAt(position);
    if (unit === 'B' || unit === 'b') {
      return { whole: tag.slice(index, wholeEnd), fraction };
    }
    index = wholeEnd;
  }
  return null;
}

/**
 * A model's size from its tags: the first tag that states one wins, rounded to
 * whole billions (at least 1). No size in any tag reads as "Unknown", sized like
 * a 7B model, as before.
 */
export function guessHfParameterCount(tags: readonly string[]): HfParameterCountGuess {
  for (const tag of tags) {
    const stated = findHfSizeToken(tag);
    if (stated !== null) {
      const size = stated.fraction.length > 0 ? `${stated.whole}.${stated.fraction}` : stated.whole;
      return { label: `${size}B`, billions: Math.max(1, Math.round(Number(size))) };
    }
  }
  return { label: HF_UNKNOWN_PARAMETER_LABEL, billions: HF_UNKNOWN_PARAMETER_BILLIONS };
}
