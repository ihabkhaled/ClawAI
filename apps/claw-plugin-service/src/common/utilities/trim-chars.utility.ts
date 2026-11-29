/**
 * `text` without its leading and trailing characters that appear in `chars`: what a regex like
 * `/^_+|_+$/g` removed, with a loop. A trailing `x+$` is retried from every character of a long run
 * that does not reach the end, which is quadratic; the loop reads each character once
 * (2026-11-29). `chars` holds single UTF-16 units.
 */
export function trimChars(text: string, chars: string): string {
  let start = 0;
  while (start < text.length && chars.includes(text.charAt(start))) {
    start += 1;
  }
  let end = text.length;
  while (end > start && chars.includes(text.charAt(end - 1))) {
    end -= 1;
  }
  return text.slice(start, end);
}
