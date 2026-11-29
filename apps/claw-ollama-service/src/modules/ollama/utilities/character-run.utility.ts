/** `[0-9]`, the set `\d` reads. */
export function isAsciiDigit(character: string): boolean {
  return character.length === 1 && character >= '0' && character <= '9';
}

/** `[a-z]`. */
export function isLowerAsciiLetter(character: string): boolean {
  return character.length === 1 && character >= 'a' && character <= 'z';
}

/** Where the run of characters `accepts` starting at `start` ends (`start` when there is none). */
export function characterRunEnd(
  text: string,
  start: number,
  accepts: (character: string) => boolean,
): number {
  let end = start;
  while (end < text.length && accepts(text.charAt(end))) {
    end += 1;
  }
  return end;
}

/**
 * Where `<digits>[.<digits>]` starting at `start` ends, as `\d+(?:\.\d+)?` reads it
 * greedily: the dot and fraction are taken only when at least one digit follows the
 * dot. `start` must hold a digit.
 */
export function decimalRunEnd(text: string, start: number): number {
  const wholeEnd = characterRunEnd(text, start, isAsciiDigit);
  if (text.charAt(wholeEnd) !== '.') {
    return wholeEnd;
  }
  const fractionEnd = characterRunEnd(text, wholeEnd + 1, isAsciiDigit);
  return fractionEnd > wholeEnd + 1 ? fractionEnd : wholeEnd;
}
