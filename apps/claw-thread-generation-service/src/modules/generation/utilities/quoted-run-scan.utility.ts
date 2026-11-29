import {
  QUOTED_RUN_CLOSERS,
  QUOTED_RUN_OPENERS,
  QUOTED_RUN_STOPS,
} from '../constants/research-queries.constants';

/** Index of the first character that ends a quoted run at or after `from`, or the text length. */
function quotedRunEnd(text: string, from: number): number {
  let index = from;
  while (index < text.length && !QUOTED_RUN_STOPS.has(text.charAt(index))) index += 1;
  return index;
}

/**
 * The text between each opening quote and its closing quote, in order: the same captures as
 * `matchAll` of the regex `["“„«「『]([^"“”»」』\n]+)["”»」』]` (`gu`). That regex re-read a run of
 * opening quotes that has no closing quote from every one of them, so a long topic of `„` cost the
 * square of its length (2026-11-29: 2.2 s at 30,000 characters, 19 s at 100,000, and a topic may
 * hold 1,000,000). A run that fails for one opening quote fails for every opening quote inside it (they end
 * at the same character), so the scan resumes at that character and reads each character once.
 */
export function findQuotedRuns(text: string): string[] {
  const found: string[] = [];
  let index = 0;
  while (index < text.length) {
    if (!QUOTED_RUN_OPENERS.has(text.charAt(index))) {
      index += 1;
      continue;
    }
    const stop = quotedRunEnd(text, index + 1);
    if (stop > index + 1 && QUOTED_RUN_CLOSERS.has(text.charAt(stop))) {
      found.push(text.slice(index + 1, stop));
      index = stop + 1;
    } else {
      index = stop;
    }
  }
  return found;
}
