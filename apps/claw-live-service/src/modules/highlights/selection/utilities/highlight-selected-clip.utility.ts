// What selection stores: every candidate's verdict, and for each chosen one a clip with its
// explanation (`highlight_clips.explanation`, read by the jobs package) and template text.

import { HighlightVerificationStatus } from '@claw/shared-types';

import { isInLanguage } from '../../../../common/utilities/language.utility';
import { cleanHighlightText } from '../../research/utilities/highlight-untrusted-text.utility';
import { highlightTemplateCopy } from '../../copy/utilities/highlight-copy-template.utility';
import {
  HIGHLIGHT_CLIP_MAX_EVIDENCE_ITEMS,
  HIGHLIGHT_CLIP_MAX_JURORS,
  HIGHLIGHT_CLIP_REASON_MAX_CHARS,
} from '../constants/highlight-ranking.constants';
import { HighlightDropReason } from '../enums/highlight-drop-reason.enum';
import type {
  HighlightCandidateVerdict,
  HighlightClipContext,
  HighlightPickResult,
  HighlightScoredCandidate,
  HighlightSelectedClip,
} from '../types/highlight-selection.types';
import { highlightVoteQuality } from './highlight-juror-score.utility';

/** The words of the judge who liked it most, in the user's language; else what was observed. */
export function highlightClipReason(
  item: HighlightScoredCandidate,
  context: Pick<HighlightClipContext, 'language'>,
): string {
  const best = [...item.votes]
    .filter((vote) => vote.why !== '')
    .sort(
      (first, second) =>
        highlightVoteQuality(second) - highlightVoteQuality(first) ||
        first.position - second.position,
    )[0];
  const observed = item.candidate.reason;
  const fallback = isInLanguage(observed, context.language) ? observed : '';
  return cleanHighlightText(best?.why ?? fallback, HIGHLIGHT_CLIP_REASON_MAX_CHARS);
}

/** The seconds inside the cut that support it: what was observed, then what the judges cited. */
function evidenceOf(item: HighlightScoredCandidate): { atMs: number; note: null }[] {
  const times = [
    ...item.candidate.evidence.map((entry) => entry.atMs),
    ...item.votes.flatMap((vote) => vote.evidenceMs),
  ];
  const seen = new Set<number>();
  return times
    .filter((atMs) => {
      const second = Math.floor(atMs / 1_000);
      const keep = atMs >= item.cut.startMs && atMs <= item.cut.endMs && !seen.has(second);
      if (keep) seen.add(second);
      return keep;
    })
    .slice(0, HIGHLIGHT_CLIP_MAX_EVIDENCE_ITEMS)
    .sort((first, second) => first - second)
    .map((atMs) => ({ atMs, note: null }));
}

export function toHighlightSelectedClip(
  item: HighlightScoredCandidate,
  rank: number,
  context: HighlightClipContext,
): HighlightSelectedClip {
  const reason = highlightClipReason(item, context);
  const { startMs, endMs, boundary } = item.cut;
  return {
    candidateId: item.candidate.id,
    rank,
    startMs,
    endMs,
    category: item.category,
    ...highlightTemplateCopy({
      reason,
      sourceTitle: context.sourceTitle,
      rank,
      category: item.category,
      startMs,
      endMs,
      brief: context.brief,
      language: context.language,
    }),
    explanation: {
      reason,
      evidence: evidenceOf(item),
      // "Proposed by" counts the judges who would publish it.
      proposedBy: Math.min(HIGHLIGHT_CLIP_MAX_JURORS, item.keeps),
      jurorCount: Math.min(HIGHLIGHT_CLIP_MAX_JURORS, item.votes.length),
      agreement: item.agreement,
      boundary,
      verification: item.verification,
      flags: item.flags,
    },
  };
}

function dropReasonFor(
  item: HighlightScoredCandidate,
  rank: number | null,
  pick: HighlightPickResult,
): HighlightDropReason | null {
  if (rank !== null) return null;
  if (item.dropReason !== null) return item.dropReason;
  return pick.duplicates.has(item.candidate.candidateKey)
    ? HighlightDropReason.DUPLICATE
    : HighlightDropReason.NOT_SELECTED;
}

export function toHighlightCandidateVerdict(
  item: HighlightScoredCandidate,
  pick: HighlightPickResult,
  briefRevision: number | null,
): HighlightCandidateVerdict {
  const index = pick.chosen.indexOf(item);
  const rank = index === -1 ? null : index + 1;
  const judged = item.votes.length > 0;
  const unsupported = item.dropReason === HighlightDropReason.UNSUPPORTED;
  return {
    candidateId: item.candidate.id,
    startMs: item.cut.startMs,
    endMs: item.cut.endMs,
    category: item.category,
    finalScore: judged ? item.finalScore : null,
    rank,
    details: {
      support: judged ? item.support : 0,
      agreement: judged ? item.agreement : null,
      agreementScore: judged ? item.agreementScore : null,
      boundary: item.cut.boundary,
      verification: unsupported ? HighlightVerificationStatus.DISPUTED : item.verification,
      flags: item.flags,
      dropReason: dropReasonFor(item, rank, pick),
      briefRevision,
    },
  };
}
