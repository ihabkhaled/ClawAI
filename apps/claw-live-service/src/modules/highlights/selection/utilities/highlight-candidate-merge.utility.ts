// The merge of the windows: one moment once, the shortlist no longer than the estimate assumed.

import {
  HIGHLIGHT_CANDIDATE_KEY_DIGITS,
  HIGHLIGHT_CANDIDATE_KEY_PREFIX,
} from '../constants/highlight-candidate.constants';
import type { HighlightProposal } from '../types/highlight-selection.types';
import { isHighlightRepeatedText, isSameHighlightMoment } from './highlight-moment.utility';
import type { HighlightShortlistSettings } from '../../contracts/types/highlight-policy.types';
import { highlightShortlistSize } from '../../contracts/utilities/highlight-shortlist.utility';

// How many candidates the picks judge is the contract's one rule (`highlightShortlistSize`), the same
// function the estimate the user approved calls: a longer list would cost more judge calls than were quoted.
export { highlightShortlistSize };

function byScore(first: HighlightProposal, second: HighlightProposal): number {
  return second.score - first.score || first.startMs - second.startMs;
}

/** Drops a weaker copy of a moment: overlapping, the same payoff, or a replay told the same way. */
function distinct(proposals: readonly HighlightProposal[]): HighlightProposal[] {
  const kept: HighlightProposal[] = [];
  for (const proposal of [...proposals].sort(byScore)) {
    const repeated = kept.some(
      (other) =>
        isSameHighlightMoment(other, proposal) ||
        isHighlightRepeatedText(other.reason, proposal.reason),
    );
    if (!repeated) kept.push(proposal);
  }
  return kept;
}

/**
 * The shortlist from every window's proposals: first the best of each window, so a quiet part of
 * the video is still seen, then the strongest of the rest. Returned in source order. It is never
 * filled with anything that was not observed. `settings` are the job's pinned policy: five candidates a clip up
 * to 150 unless that version says otherwise.
 */
export function mergeHighlightProposals(
  windows: readonly (readonly HighlightProposal[])[],
  clipCount: number,
  settings?: HighlightShortlistSettings | null,
): HighlightProposal[] {
  const size = highlightShortlistSize(clipCount, settings);
  const clean = windows.some((proposals) => proposals.some((item) => !item.midSpeech));
  // A cut in speech is kept only when the whole video has no cut between sentences to offer.
  const usable = clean
    ? windows.map((proposals) => proposals.filter((item) => !item.midSpeech))
    : windows;
  const all = distinct(usable.flat());
  const surviving = new Set(all);
  const leaders = usable
    .flatMap((proposals) => [...proposals].sort(byScore).find((item) => surviving.has(item)) ?? [])
    .sort(byScore)
    .slice(0, size);
  const taken = new Set(leaders);
  const rest = all.filter((item) => !taken.has(item)).slice(0, size - leaders.length);
  return [...leaders, ...rest].sort((first, second) => first.startMs - second.startMs);
}

export function highlightCandidateKey(index: number): string {
  return `${HIGHLIGHT_CANDIDATE_KEY_PREFIX}${String(index + 1).padStart(HIGHLIGHT_CANDIDATE_KEY_DIGITS, '0')}`;
}
