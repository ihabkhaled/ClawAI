import { pathnameOf } from '../request-path';

const MAX_DECODE_DEPTH = 3;

function decodeOnce(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    // Not valid encoding: read it as written.
    return text;
  }
}

/** The path as a server could read it: no query, decoded, single slashes, lower case. */
export function readablePath(rawPath: string): string {
  let current = pathnameOf(rawPath);
  for (let depth = 0; depth < MAX_DECODE_DEPTH; depth += 1) {
    const next = decodeOnce(current);
    if (next === current) break;
    current = next;
  }
  return current.toLowerCase().replace(/\/{2,}/g, '/');
}
