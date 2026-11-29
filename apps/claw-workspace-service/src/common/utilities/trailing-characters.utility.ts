/**
 * `text` without the run of `characters` (single UTF-16 code units) at its end,
 * found by walking back from the end once.
 *
 * The pattern this replaces, `/\/+$/`, is tried again from every character of a
 * run that stops short of the end, so its time grows with the square of the run:
 * 200,000 `/` before one letter took 13 seconds. A GitLab write payload's
 * `baseUrl` is user or model text, up to the 10 MB body limit.
 */
export function trimTrailingCharacters(text: string, characters: string): string {
  let end = text.length;
  while (end > 0 && characters.includes(text.charAt(end - 1))) end -= 1;
  return text.slice(0, end);
}
