/**
 * Linear trims of a character set, for names and titles a user or a model wrote (2026-11-29).
 *
 * They replace regexes like `/^[. ]+|[. ]+$/gu` and `/[.,;:!?]+$/gu`: a trailing `[…]+$` is
 * retried from every character of a long run that does not reach the end, which is quadratic
 * (a 200,000-character run took about 20 s). The results are the same: the longest leading and
 * trailing runs of `chars` go. `chars` holds single UTF-16 units (all ASCII here), so a loop over
 * units equals the regexes' code-point reading.
 */

/** `text` without its leading and trailing characters that appear in `chars`. */
export function trimChars(text: string, chars: string): string {
  let start = 0;
  while (start < text.length && chars.includes(text.charAt(start))) {
    start += 1;
  }
  return trimEndChars(text.slice(start), chars);
}

/** `text` without its trailing characters that appear in `chars`. */
export function trimEndChars(text: string, chars: string): string {
  let end = text.length;
  while (end > 0 && chars.includes(text.charAt(end - 1))) {
    end -= 1;
  }
  return text.slice(0, end);
}
