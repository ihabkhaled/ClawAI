import { pathnameOf } from '../../request-path';
import type { ParsedNginxAccessLine } from '../types';
import { readsFileThroughParameter, withoutSearchValues } from './file-parameters';
import { matchableText, normalisedHalf } from './normalise';
import { SIGNATURE_FAMILIES, SYSTEM_FILE_PATTERNS } from './signature-families.constants';
import type { RequestPart, SignatureFamily, SignatureMatch } from './signature.types';

export type RequestTexts = readonly (readonly [RequestPart, string])[];

export function requestTexts(line: ParsedNginxAccessLine): RequestTexts {
  const path = pathnameOf(line.path);
  return [
    ['path', matchableText(path)],
    // Only in a query does `+` mean a space.
    ['query', matchableText(line.path.slice(path.length), true)],
    ['referer', matchableText(line.referer)],
    ['userAgent', matchableText(line.userAgent)],
  ];
}

/** The strongest pattern of one family found in one part of the request. */
function matchIn(family: SignatureFamily, part: RequestPart, text: string): SignatureMatch | null {
  const strongHere =
    part === 'path' ? [...family.patterns, ...(family.pathPatterns ?? [])] : family.patterns;
  const searchless = part === 'path' ? text : withoutSearchValues(text);
  const strong =
    strongHere.find((pattern) => pattern.test(text)) ??
    family.outsideSearchPatterns?.find((pattern) => pattern.test(searchless));
  const found = strong ?? family.weakPatterns?.find((pattern) => pattern.test(text));
  if (found === undefined) return null;
  return {
    category: family.category,
    part,
    pattern: found.source,
    weak: strong === undefined,
  };
}

export function findSignatureMatches(texts: RequestTexts): SignatureMatch[] {
  const matches: SignatureMatch[] = [];
  for (const family of SIGNATURE_FAMILIES) {
    for (const [part, text] of texts) {
      if (!family.parts.includes(part)) continue;
      const match = matchIn(family, part, text);
      if (match !== null) matches.push(match);
    }
  }
  return matches;
}

/**
 * A served request is a read of our files when the traversal or system file is in the path itself, or a
 * file-like parameter's value is such a path. A referer, a user agent or a search for "/etc/passwd"
 * proves nothing.
 */
export function asksForServerFile(
  matches: readonly SignatureMatch[],
  texts: RequestTexts,
): boolean {
  if (matches.some((match) => match.category === 'path-traversal' && match.part === 'path')) {
    return true;
  }
  return texts.some(([part, text]) => {
    if (part === 'path') return SYSTEM_FILE_PATTERNS.some((pattern) => pattern.test(text));
    return part === 'query' && readsFileThroughParameter(normalisedHalf(text));
  });
}
