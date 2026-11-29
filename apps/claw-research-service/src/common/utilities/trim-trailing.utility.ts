/**
 * `value` without the run of `characters` (ASCII) at its end, in one pass from the end. The same
 * result as `value.replace(/\/+$/u, '')` for `'/'`, but that pattern restarts at every character
 * of a long run that is followed by something else: 200,000 slashes and a letter held the thread
 * for 11 s (2026-11-29).
 */
export function trimTrailing(value: string, characters: string): string {
  let end = value.length;
  while (end > 0 && characters.includes(value.charAt(end - 1))) {
    end -= 1;
  }
  return end === value.length ? value : value.slice(0, end);
}
