/**
 * `text` without the slashes it ends with, which is what `text.replace(/\/+$/, '')`
 * returned, found by walking back from the end.
 *
 * The regex retried its slash run from every start inside a long run of slashes
 * that was not at the end of the string, so its cost grew with the square of the
 * run (2.3 s on a 100,000-character run, measured 2026-11-29). This loop reads
 * each trailing character once.
 */
export function trimTrailingSlashes(text: string): string {
  let end = text.length;
  while (end > 0 && text.endsWith('/', end)) {
    end -= 1;
  }
  return end === text.length ? text : text.slice(0, end);
}
