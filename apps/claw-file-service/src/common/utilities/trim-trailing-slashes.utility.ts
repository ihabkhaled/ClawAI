/**
 * `text` without its trailing `/` characters: what `.replace(/\/+$/, '')` removed, with a loop.
 * The regex retried `\/+$` from every slash of a long run that does not reach the end, which is
 * quadratic: an archive entry named `a` + 200,000 slashes + `b` took about 17 s (2026-11-29).
 */
export function trimTrailingSlashes(text: string): string {
  let end = text.length;
  while (end > 0 && text.charAt(end - 1) === '/') {
    end -= 1;
  }
  return text.slice(0, end);
}
