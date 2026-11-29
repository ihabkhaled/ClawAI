/**
 * `html` with every `<…>` that holds at least one character replaced by
 * `replacement`: the same result as `html.replaceAll(/<[^>]+>/g, replacement)`,
 * found by forward searches only.
 *
 * Mail HTML is the sender's. With the pattern, every `<` that is never closed
 * rescanned the rest of the part, so a part of `<` cost the square of its
 * length (200,000 characters held the service's only thread for 15 seconds).
 * Here no character is searched more than twice.
 */
export function stripHtmlTags(html: string, replacement: string): string {
  const parts: string[] = [];
  let kept = 0;
  let from = 0;
  for (;;) {
    const open = html.indexOf('<', from);
    const close = open === -1 ? -1 : html.indexOf('>', open + 1);
    if (close === -1) {
      parts.push(html.slice(kept));
      return parts.join('');
    }
    if (close === open + 1) {
      // `<>` is not a tag: carry on after it.
      from = close;
      continue;
    }
    parts.push(html.slice(kept, open), replacement);
    kept = close + 1;
    from = kept;
  }
}
