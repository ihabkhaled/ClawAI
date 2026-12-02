import {
  HighlightAgreement,
  HighlightBoundaryQuality,
  HighlightModerationFlag,
  HighlightVerificationStatus,
} from '@claw/shared-types';
import { z } from 'zod';

import {
  HIGHLIGHT_CANDIDATE_MAX_DROP_REASON_CHARS,
  HIGHLIGHT_CANDIDATE_MAX_EVIDENCE,
  HIGHLIGHT_EVIDENCE_MAX_NOTE_CHARS,
  HIGHLIGHT_EVIDENCE_SOURCES,
  HIGHLIGHT_VOTE_MAX_DIMENSION_SCORE,
  HIGHLIGHT_VOTE_MAX_WHY_CHARS,
} from '../constants/highlight-schema.constants';
import { highlightPlainText as plainText } from './highlight-plain-text.schema';

/** One second the candidate stands on. A claim without evidence is never auto-eligible. */
export const highlightCandidateEvidenceItemSchema = z.object({
  source: z.enum(HIGHLIGHT_EVIDENCE_SOURCES),
  atMs: z.number().int().min(0),
  note: plainText(HIGHLIGHT_EVIDENCE_MAX_NOTE_CHARS).nullable(),
});

/** `highlight_candidates.evidence`. */
export const highlightCandidateEvidenceSchema = z
  .array(highlightCandidateEvidenceItemSchema)
  .max(HIGHLIGHT_CANDIDATE_MAX_EVIDENCE);

/**
 * `highlight_candidates.details`: what selection decided about a candidate. CANDIDATES writes the
 * proposal side, JUDGE the scoring side; FINALIZE and the clip explanation read all of it.
 */
export const highlightCandidateDetailsSchema = z.object({
  /** Distinct proposing judges over valid judges, 0..1. */
  support: z.number().min(0).max(1),
  /** Null until judged. */
  agreement: z.enum(HighlightAgreement).nullable(),
  /** 0..1: how close the judges' scores were (1 = identical). Null until judged. */
  agreementScore: z.number().min(0).max(1).nullable(),
  boundary: z.enum(HighlightBoundaryQuality),
  verification: z.enum(HighlightVerificationStatus).nullable(),
  flags: z
    .array(z.enum(HighlightModerationFlag))
    .max(Object.values(HighlightModerationFlag).length),
  /** A short reason code when the candidate was dropped (duplicate, flagged, outside a window). */
  dropReason: plainText(HIGHLIGHT_CANDIDATE_MAX_DROP_REASON_CHARS).nullable(),
  /** The research brief revision the candidate was judged under, or null without a brief. */
  briefRevision: z.number().int().min(1).nullable(),
});

const dimensionScoreSchema = z
  .number()
  .int()
  .min(0)
  .max(HIGHLIGHT_VOTE_MAX_DIMENSION_SCORE)
  .nullable();

/** The model that gave a vote when it was not the pick: a replacement (ADR-255). */
export const highlightVoteAnsweredBySchema = z.object({
  provider: z.string().min(1).max(200),
  model: z.string().min(1).max(300),
});

/**
 * `highlight_votes.details`: one judge's per-dimension scores. A missing score is null, never 0. A
 * suggested better boundary (both ends given) must end after it starts. `answeredBy` is set only
 * when a replacement of the pick gave the vote.
 */
export const highlightVoteDetailsSchema = z
  .object({
    answeredBy: highlightVoteAnsweredBySchema.optional(),
    hook: dimensionScoreSchema,
    payoff: dimensionScoreSchema,
    standalone: dimensionScoreSchema,
    categoryFit: dimensionScoreSchema,
    betterStartMs: z.number().int().min(0).nullable(),
    betterEndMs: z.number().int().min(0).nullable(),
    flags: z
      .array(z.enum(HighlightModerationFlag))
      .max(Object.values(HighlightModerationFlag).length),
    why: plainText(HIGHLIGHT_VOTE_MAX_WHY_CHARS),
  })
  .refine(
    (vote) =>
      vote.betterStartMs === null ||
      vote.betterEndMs === null ||
      vote.betterEndMs > vote.betterStartMs,
    'a suggested boundary must end after it starts',
  );

export type HighlightCandidateEvidence = z.infer<typeof highlightCandidateEvidenceSchema>;
export type HighlightCandidateDetails = z.infer<typeof highlightCandidateDetailsSchema>;
export type HighlightVoteDetails = z.infer<typeof highlightVoteDetailsSchema>;
