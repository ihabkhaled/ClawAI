/**
 * Removes the run of `isLeading` characters a text starts with and the run of
 * `isTrailing` characters it ends with: exactly what
 * `text.replaceAll(/^[L]+|[T]+$/g, '')` returns for those two character
 * classes, including when the runs overlap (the result is then empty). The
 * regex retried its trailing alternative from every position inside a run that
 * did not reach the end, which is quadratic in that run's length; two index
 * walks are not. Classes are tested per UTF-16 code unit, which is what the
 * regex did for classes of BMP characters (with or without the `u` flag).
 */
export function trimRunEnds(
  text: string,
  isLeading: (code: number) => boolean,
  isTrailing: (code: number) => boolean,
): string {
  let start = 0;
  while (start < text.length && isLeading(text.charCodeAt(start))) {
    start += 1;
  }
  let end = text.length;
  while (end > start && isTrailing(text.charCodeAt(end - 1))) {
    end -= 1;
  }
  return start === 0 && end === text.length ? text : text.slice(start, end);
}
