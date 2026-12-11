import { TRAILING_HIGH_SURROGATE_PATTERN } from '../constants/answer-segment.constants';

/**
 * `slice(0, max)` that never ends in half of a surrogate pair. Postgres refuses
 * a JSON value with a lone surrogate, so an emoji cut in two would lose the
 * whole message it is saved on.
 */
export function cutToWholeCharacters(text: string, maxChars: number): string {
  const cut = text.slice(0, maxChars);
  return cut.length === text.length ? cut : cut.replace(TRAILING_HIGH_SURROGATE_PATTERN, '');
}
