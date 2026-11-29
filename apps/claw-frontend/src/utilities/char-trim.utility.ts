/**
 * `text` without its trailing run of characters that `isTrimmed` accepts, read once from the end.
 * Replaces `/x+$/`: a regex retries that run from each of its characters when it does not reach the
 * end, which took 15 s on 200,000 zeros followed by a 1 (2026-11-29).
 */
export function trimEndWhere(text: string, isTrimmed: (char: string) => boolean): string {
  let end = text.length;
  while (end > 0 && isTrimmed(text.charAt(end - 1))) {
    end -= 1;
  }
  return text.slice(0, end);
}

/** `text` without its leading and trailing runs of characters that `isTrimmed` accepts (`/^x+|x+$/g`). */
export function trimWhere(text: string, isTrimmed: (char: string) => boolean): string {
  let start = 0;
  while (start < text.length && isTrimmed(text.charAt(start))) {
    start += 1;
  }
  return trimEndWhere(text.slice(start), isTrimmed);
}
