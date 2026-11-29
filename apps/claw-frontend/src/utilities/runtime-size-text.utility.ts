import { RUNTIME_SIZE_UNITS } from '@/constants/model-scale.constants';
import type { RuntimeSizeText } from '@/types/model-scale.types';
import { runLength, skipWhitespace } from '@/utilities/text-scan.utility';

function isAsciiDigit(char: string): boolean {
  return char >= '0' && char <= '9';
}

/** True when `word` is at `index`, its ASCII letters in either case (a non-unicode `/i` match). */
function hasWordAt(text: string, index: number, word: string): boolean {
  for (let offset = 0; offset < word.length; offset += 1) {
    const expected = word.charAt(offset);
    const actual = text.charAt(index + offset);
    if (actual !== expected && actual !== expected.toUpperCase()) {
      return false;
    }
  }
  return true;
}

/**
 * One half of a runtime's size string: spaces, a number (`12`, `7.6`, `1.`), spaces, a unit letter
 * (k, m, b or t, either case), then each word of `suffix` with spaces before it, and spaces to the
 * end. Null for anything else. The same strings the patterns `^\s*(\d+\.?\d*)\s*([kmbt])\s*$` and
 * `…\s*active\s*\)\s*$` (flag `i`) accepted, read in one pass.
 */
export function readRuntimeSizeText(
  text: string,
  suffix: readonly string[],
): RuntimeSizeText | null {
  const numberStart = skipWhitespace(text, 0);
  const wholeDigits = runLength(text, numberStart, isAsciiDigit);
  if (wholeDigits === 0) {
    return null;
  }
  let numberEnd = numberStart + wholeDigits;
  if (text.charAt(numberEnd) === '.') {
    numberEnd += 1 + runLength(text, numberEnd + 1, isAsciiDigit);
  }
  const unitAt = skipWhitespace(text, numberEnd);
  const unit = text.charAt(unitAt);
  if (!RUNTIME_SIZE_UNITS.has(unit)) {
    return null;
  }
  let index = unitAt + 1;
  for (const word of suffix) {
    index = skipWhitespace(text, index);
    if (!hasWordAt(text, index, word)) {
      return null;
    }
    index += word.length;
  }
  return skipWhitespace(text, index) === text.length
    ? { amount: text.slice(numberStart, numberEnd), unit }
    : null;
}
