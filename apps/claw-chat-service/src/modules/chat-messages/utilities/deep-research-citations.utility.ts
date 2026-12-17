import { DEEP_RESEARCH_CITATION_GROUP } from '../constants/deep-research.constants';
import type { CitationCleanResult } from '../types/deep-research.types';

/**
 * Citations belong to code, not to the model: only `[n]` where n is the number of a source this job collected
 * survives. A number the model made up is removed, so the report cannot point at a source that does not exist.
 */

/** The numbers of a `[1, 2; 3]` group, or null when the group is anything else (it is then left as written). */
function citationNumbers(group: string): number[] | null {
  if (!/^\d/u.test(group) || !/\d$/u.test(group)) {
    return null;
  }
  const numbers: number[] = [];
  for (const part of group.split(/[,;]/u)) {
    const trimmed = part.trim();
    if (!/^\d{1,4}$/u.test(trimmed)) {
      return null;
    }
    numbers.push(Number.parseInt(trimmed, 10));
  }
  return numbers;
}

export function cleanCitations(text: string, known: ReadonlySet<number>): CitationCleanResult {
  let removed = 0;
  const cited = new Set<number>();
  const cleaned = text.replaceAll(DEEP_RESEARCH_CITATION_GROUP, (match, group: string) => {
    const numbers = citationNumbers(group);
    if (numbers === null) {
      return match;
    }
    const kept = numbers.filter((n) => known.has(n));
    removed += numbers.length - kept.length;
    for (const n of kept) cited.add(n);
    return kept.length === 0 ? '' : `[${kept.join('][')}]`;
  });
  // A citation removed at the end of a sentence leaves a space before the full stop.
  const tidy = cleaned.replaceAll(/[ \t]+([.,;:!?])/gu, '$1');
  return { text: tidy, removed, cited: [...cited].sort((a, b) => a - b) };
}
