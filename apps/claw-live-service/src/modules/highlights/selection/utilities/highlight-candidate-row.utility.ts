// A stored candidate read back, and a merged proposal turned into a row. A stored Json that does
// not parse reads as absent.

import { HighlightBoundaryQuality, HighlightCategory } from '@claw/shared-types';

import { type HighlightCandidateCreateInput } from '../../../../generated/prisma';
import { HIGHLIGHT_CATEGORY_PACKS } from '../../contracts/constants/highlight-category.constants';
import {
  highlightCandidateDetailsSchema,
  highlightCandidateEvidenceSchema,
} from '../../contracts/schemas/highlight-candidate.schema';
import { toEnumMember } from '../../contracts/utilities/highlight-enum.utility';
import type {
  HighlightCandidateRow,
  HighlightProposal,
  HighlightStoredCandidate,
} from '../types/highlight-selection.types';
import { highlightCandidateKey } from './highlight-candidate-merge.utility';

/** What the user asked for; with nothing named, the categories every job has. */
export function highlightAllowedCategories(
  wanted: readonly HighlightCategory[],
): HighlightCategory[] {
  return wanted.length > 0 ? [...wanted] : [...(HIGHLIGHT_CATEGORY_PACKS[0]?.categories ?? [])];
}

export function toHighlightStoredCandidate(row: HighlightCandidateRow): HighlightStoredCandidate {
  const evidence = highlightCandidateEvidenceSchema.safeParse(row.evidence);
  const details = highlightCandidateDetailsSchema.safeParse(row.details);
  const items = evidence.success ? evidence.data : [];
  return {
    id: row.id,
    candidateKey: row.candidateKey,
    startMs: row.startMs,
    endMs: row.endMs,
    category: toEnumMember(HighlightCategory, row.category) ?? HighlightCategory.BEST_SCENE,
    reason: row.reason,
    localScore: row.localScore,
    // The first evidence item is the payoff.
    payoffMs: items[0]?.atMs ?? Math.round((row.startMs + row.endMs) / 2),
    evidence: items,
    boundary: details.success ? details.data.boundary : HighlightBoundaryQuality.HARD,
  };
}

export function toHighlightCandidateData(
  jobId: string,
  proposal: HighlightProposal,
  index: number,
  briefRevision: number | null,
): HighlightCandidateCreateInput {
  return {
    jobId,
    candidateKey: highlightCandidateKey(index),
    startMs: proposal.startMs,
    endMs: proposal.endMs,
    category: proposal.category,
    reason: proposal.reason,
    evidence: proposal.evidence,
    localScore: proposal.score,
    details: {
      support: 0,
      agreement: null,
      agreementScore: null,
      boundary: proposal.boundary,
      verification: null,
      flags: [],
      dropReason: null,
      briefRevision,
    },
  };
}
