/**
 * Trims made of loops instead of `^[...]+` / `[...]+$` regexes. An end-anchored character-class
 * regex is retried from every position of a run that does not reach the end, so a long run cost
 * the square of its length (CodeQL js/polynomial-redos). These read each character once.
 * The predicate sees one UTF-16 unit: use them for sets of characters outside the astral planes
 * (a surrogate half is in no such set, so the trim stops at it exactly as the `u` regex did).
 */

/** The text without its longest leading run of characters `isTrimmed` accepts. */
export function trimStartWhere(text: string, isTrimmed: (character: string) => boolean): string {
  let start = 0;
  while (start < text.length && isTrimmed(text.charAt(start))) start += 1;
  return text.slice(start);
}

/** The text without its longest trailing run of characters `isTrimmed` accepts. */
export function trimEndWhere(text: string, isTrimmed: (character: string) => boolean): string {
  let end = text.length;
  while (end > 0 && isTrimmed(text.charAt(end - 1))) end -= 1;
  return text.slice(0, end);
}

/** Both runs removed, as `replaceAll(/^[...]+|[...]+$/g, '')` did; a text made only of them becomes ''. */
export function trimWhere(text: string, isTrimmed: (character: string) => boolean): string {
  return trimEndWhere(trimStartWhere(text, isTrimmed), isTrimmed);
}
