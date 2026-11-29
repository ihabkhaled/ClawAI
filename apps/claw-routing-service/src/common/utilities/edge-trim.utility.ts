/**
 * `text` without the characters `isEdge` accepts at its start and at its end.
 *
 * The linear form of `text.replaceAll(/^[set]+|[set]+$/gu, '')`. That regex
 * retries its trailing branch from every position inside an interior run of set
 * characters, so a long run that is not at the end costs the square of its length
 * (3.9 s on 100,000 commas, measured 2026-11-29). Walking in from both ends reads
 * each character at most once.
 *
 * Characters are read as UTF-16 code units. Every set this is used with holds only
 * characters of the Basic Multilingual Plane, and a surrogate half is never in a
 * set, so the result is the same as the `u`-flag regex.
 */
export function trimEdgeCharacters(text: string, isEdge: (character: string) => boolean): string {
  let start = 0;
  let end = text.length;
  while (start < end && isEdge(text.charAt(start))) {
    start += 1;
  }
  while (end > start && isEdge(text.charAt(end - 1))) {
    end -= 1;
  }
  return start === 0 && end === text.length ? text : text.slice(start, end);
}
