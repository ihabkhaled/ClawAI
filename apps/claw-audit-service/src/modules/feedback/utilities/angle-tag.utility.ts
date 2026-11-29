/**
 * Replaces every `<…>` (empty included) with `replacement`: the same result as
 * replacing the global "<, any run of non->, >" pattern, by forward searches.
 *
 * With the pattern, every `<` that is never closed rescanned the rest of the
 * text. Once a `<` finds no `>` after it, no later `<` can either, so the scan
 * stops there.
 */
export function replaceAngleTags(value: string, replacement: string): string {
  let output = '';
  let copied = 0;
  let open = value.indexOf('<');
  while (open !== -1) {
    const close = value.indexOf('>', open + 1);
    if (close === -1) break;
    output += value.slice(copied, open) + replacement;
    copied = close + 1;
    open = value.indexOf('<', copied);
  }
  return output + value.slice(copied);
}
