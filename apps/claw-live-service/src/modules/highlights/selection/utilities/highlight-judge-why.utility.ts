// A judge's comment is shown to the user. The candidate ids a judge sees mean nothing to the user,
// so whatever names one is cut: the clause that holds it, or else the whole sentence.

import {
  HIGHLIGHT_WHY_CLAUSE_SEPARATORS,
  HIGHLIGHT_WHY_MIN_CLAUSE_CHARS,
  HIGHLIGHT_WHY_WIDE_STOP,
  HIGHLIGHT_WHY_WORD_CHAR_PATTERN,
} from '../constants/highlight-judge-why.constants';

const sentenceSegmenter = new Intl.Segmenter(undefined, { granularity: 'sentence' });

/** Where the first of the ids appears as a word of its own, or -1. Both inputs are lower case. */
function firstKeyAt(text: string, keys: readonly string[]): number {
  let found = -1;
  for (const key of keys) {
    for (let at = text.indexOf(key); at !== -1; at = text.indexOf(key, at + 1)) {
      const alone =
        !HIGHLIGHT_WHY_WORD_CHAR_PATTERN.test(text.charAt(at - 1)) &&
        !HIGHLIGHT_WHY_WORD_CHAR_PATTERN.test(text.charAt(at + key.length));
      if (!alone) continue;
      if (found === -1 || at < found) found = at;
      break;
    }
  }
  return found;
}

/** What stands before the clause that names an id, ended as a sentence; empty when too little. */
function clauseBefore(sentence: string, at: number): string {
  const cut = Math.max(
    ...HIGHLIGHT_WHY_CLAUSE_SEPARATORS.map((separator) => sentence.lastIndexOf(separator, at)),
  );
  const head = cut === -1 ? '' : sentence.slice(0, cut).trim();
  if (head.length < HIGHLIGHT_WHY_MIN_CLAUSE_CHARS) return '';
  const wide = sentence.includes(HIGHLIGHT_WHY_WIDE_STOP);
  return `${head}${wide ? HIGHLIGHT_WHY_WIDE_STOP : '.'}`;
}

/** The caller bounds the comment's length first. */
export function highlightWhyWithoutIds(why: string, candidateKeys: Iterable<string>): string {
  const keys = [...candidateKeys].map((key) => key.toLowerCase());
  if (firstKeyAt(why.toLowerCase(), keys) === -1) return why;
  let kept = '';
  for (const { segment } of sentenceSegmenter.segment(why)) {
    const at = firstKeyAt(segment.toLowerCase(), keys);
    if (at === -1) {
      kept += segment;
      continue;
    }
    const head = clauseBefore(segment, at);
    kept += head === '' ? '' : `${head} `;
  }
  return kept.trim();
}
