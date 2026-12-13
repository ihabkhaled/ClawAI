import {
  HighlightAgreement,
  HighlightBoundaryQuality,
  HighlightCategory,
  HighlightModerationFlag,
  HighlightVerificationStatus,
} from '@claw/shared-types';
import { z } from 'zod';

import {
  highlightCandidateDetailsSchema,
  highlightCandidateEvidenceSchema,
  highlightVoteAnsweredBySchema,
} from '../../contracts/schemas/highlight-candidate.schema';
import { HIGHLIGHT_MAX_CANDIDATES_CEILING } from '../../contracts/constants/highlight-limits.constants';
import { HIGHLIGHT_CANDIDATE_REASON_MAX_CHARS } from '../constants/highlight-candidate.constants';

// The Json CANDIDATES and JUDGE keep in unit inputs and results, read back with the same care as
// any stored Json.

const offset = z.number().int().min(0);
const id = z.string().min(1).max(128);
const candidateKey = z.string().min(1).max(16);

export const highlightProposalSchema = z.object({
  startMs: offset,
  endMs: offset,
  payoffMs: offset,
  score: z.number().min(0).max(100),
  category: z.enum(HighlightCategory),
  reason: z.string().max(HIGHLIGHT_CANDIDATE_REASON_MAX_CHARS),
  boundary: z.enum(HighlightBoundaryQuality),
  // A window result stored before cuts were checked against sentences has none.
  midSpeech: z.boolean().default(false),
  evidence: highlightCandidateEvidenceSchema,
});

export const highlightWindowResultSchema = z.object({
  proposals: z.array(highlightProposalSchema).max(100),
});

export const highlightMergeResultSchema = z.object({
  candidates: z.array(highlightProposalSchema).max(HIGHLIGHT_MAX_CANDIDATES_CEILING),
});

export const highlightWindowInputSchema = z.object({ window: offset });

/** One `look:N` unit: the candidates whose close-look sheet it cuts. */
export const highlightLookInputSchema = z.object({
  candidateKeys: z.array(candidateKey).min(1).max(20),
});

/** A close-look sheet as its unit stores it (the same shape SCAN stores a sweep sheet in). */
export const highlightLookSheetSchema = z.object({
  candidateKey,
  startMs: offset,
  endMs: offset,
  frames: z.number().int().min(1).max(64),
  relativePath: z.string().min(1).max(500),
  bytes: z.string().regex(/^\d{1,15}$/u),
  sha256: z.string().min(1).max(128),
});

export const highlightLookResultSchema = z.object({
  looks: z.array(highlightLookSheetSchema).max(20),
});

export const highlightJudgeInputSchema = z.object({
  position: offset,
  candidateKeys: z.array(candidateKey).min(1).max(20),
});

export const highlightJudgeVoteSchema = z.object({
  candidateKey,
  candidateId: id,
  hook: z.number().int().min(0).max(10),
  payoff: z.number().int().min(0).max(10),
  standalone: z.number().int().min(0).max(10),
  categoryFit: z.number().int().min(0).max(10),
  category: z.enum(HighlightCategory).nullable(),
  keep: z.boolean(),
  why: z.string().max(240),
  flags: z.array(z.enum(HighlightModerationFlag)).max(9),
  betterStartMs: offset.nullable(),
  betterEndMs: offset.nullable(),
  framesSupport: z.boolean().nullable(),
  duplicateOfKey: candidateKey.nullable(),
  evidenceMs: z.array(offset).max(6),
});

export const highlightJudgeResultSchema = z.object({
  position: offset,
  votes: z.array(highlightJudgeVoteSchema).max(20),
  injectionSuspected: z.boolean(),
  /** Set only when a replacement of the pick answered (ADR-255); absent in older results. */
  answeredBy: highlightVoteAnsweredBySchema.optional(),
});

const explanationSchema = z.object({
  reason: z.string().max(600),
  evidence: z.array(z.object({ atMs: offset, note: z.string().max(160).nullable() })).max(12),
  proposedBy: offset,
  jurorCount: offset,
  agreement: z.enum(HighlightAgreement).nullable(),
  boundary: z.enum(HighlightBoundaryQuality).nullable(),
  verification: z.enum(HighlightVerificationStatus).nullable(),
  flags: z.array(z.enum(HighlightModerationFlag)).max(9),
});

export const highlightSelectResultSchema = z.object({
  clips: z
    .array(
      z.object({
        candidateId: id,
        rank: z.number().int().min(1),
        startMs: offset,
        endMs: offset,
        category: z.enum(HighlightCategory),
        title: z.string().max(400),
        description: z.string().max(5_000),
        tags: z.string().max(500),
        explanation: explanationSchema,
      }),
    )
    .max(50),
  verdicts: z
    .array(
      z.object({
        candidateId: id,
        startMs: offset,
        endMs: offset,
        category: z.enum(HighlightCategory),
        finalScore: z.number().min(0).max(100).nullable(),
        rank: z.number().int().min(1).nullable(),
        details: highlightCandidateDetailsSchema,
      }),
    )
    .max(HIGHLIGHT_MAX_CANDIDATES_CEILING),
});
