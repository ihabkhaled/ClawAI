import {
  STEP_URL_PATH_STOPS,
  STEP_URL_QUERY_MARK,
  STEP_URL_QUERY_STOPS,
  STEP_URL_SCHEME_START,
  STEP_URL_SCHEMES,
} from '../constants/step-recorder.constants';
import { isWhitespace } from './whitespace.utility';

function runEnd(text: string, from: number, stops: ReadonlySet<string>): number {
  let index = from;
  while (index < text.length) {
    const character = text.charAt(index);
    if (stops.has(character) || isWhitespace(character)) break;
    index += 1;
  }
  return index;
}

/**
 * Every `http(s)://` url's query string removed, the address kept: what replacing the regex in the
 * `STEP_URL_SCHEMES` note with its first group returned. A url whose path does not end at a `?`
 * has no query, and neither has any url starting inside that path (they end at the same place), so
 * the scan resumes after it: each character is read a bounded number of times.
 */
export function stripUrlQueries(text: string): string {
  let output = '';
  let copied = 0;
  let from = 0;
  while (from < text.length) {
    const start = text.indexOf(STEP_URL_SCHEME_START, from);
    if (start < 0) break;
    const scheme = STEP_URL_SCHEMES.find((prefix) => text.startsWith(prefix, start));
    if (scheme === undefined) {
      from = start + 1;
      continue;
    }
    const pathStart = start + scheme.length;
    const pathEnd = runEnd(text, pathStart, STEP_URL_PATH_STOPS);
    if (pathEnd === pathStart || text.charAt(pathEnd) !== STEP_URL_QUERY_MARK) {
      from = Math.max(pathEnd, start + 1);
      continue;
    }
    const queryEnd = runEnd(text, pathEnd + 1, STEP_URL_QUERY_STOPS);
    output += text.slice(copied, pathEnd);
    copied = queryEnd;
    from = queryEnd;
  }
  return output + text.slice(copied);
}
