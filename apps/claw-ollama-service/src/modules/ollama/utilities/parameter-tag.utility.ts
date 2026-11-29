import { PARAMETER_TAG_UNITS } from '../constants/discovery.constants';
import { characterRunEnd, decimalRunEnd, isAsciiDigit } from './character-run.utility';

function isUnit(character: string): boolean {
  return character.length === 1 && PARAMETER_TAG_UNITS.includes(character);
}

/**
 * The size a library tag states (`7b`, `1.5B`, `135m`), exactly as
 * `tag.match(/(\d+(?:\.\d+)?[bm])/i)?.[1]` found it, or null.
 *
 * The regex retried a digit run from every digit inside it, quadratic in the run
 * (1.0 s at 64,000 digits, measured 2026-11-29), on tags scraped from ollama.com.
 * A digit run can place its unit in only one spot (after the fraction when a dot
 * and digits follow, otherwise right after the digits), so each run is read once.
 */
export function findParameterSizeInTag(tag: string): string | null {
  let index = 0;
  while (index < tag.length) {
    if (!isAsciiDigit(tag.charAt(index))) {
      index += 1;
      continue;
    }
    const amountEnd = decimalRunEnd(tag, index);
    if (isUnit(tag.charAt(amountEnd))) {
      return tag.slice(index, amountEnd + 1);
    }
    index = characterRunEnd(tag, index, isAsciiDigit);
  }
  return null;
}
