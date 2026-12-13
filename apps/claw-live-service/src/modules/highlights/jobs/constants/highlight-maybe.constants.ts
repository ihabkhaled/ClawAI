import {
  HighlightCandidateStatus,
  HighlightJobStatus,
  HighlightStage,
  type Prisma,
} from '../../../../generated/prisma';

/** The job columns a maybe list or pick reads. */
export const HIGHLIGHT_MAYBE_JOB_SELECT = {
  id: true,
  status: true,
  clipCount: true,
  aspect: true,
  planSlug: true,
  policyVersion: true,
  approvedMaxMicroUsd: true,
  chargedMicroUsd: true,
  sourceExpiresAt: true,
  clipsExpireAt: true,
  resultsWipedAt: true,
  outputLanguage: true,
  title: true,
  contextBrief: true,
  durationMs: true,
} satisfies Prisma.HighlightJobSelect;

/** The candidate columns a maybe is read from (its votes are read apart, only for the shown ones). */
export const HIGHLIGHT_MAYBE_CANDIDATE_SELECT = {
  id: true,
  startMs: true,
  endMs: true,
  category: true,
  reason: true,
  evidence: true,
  finalScore: true,
  status: true,
  details: true,
} satisfies Prisma.HighlightCandidateSelect;

/** A maybe is a judged candidate that selection rejected: only these have a verdict. */
export const HIGHLIGHT_MAYBE_CANDIDATE_STATUS = HighlightCandidateStatus.REJECTED;

/** Statuses in which the list is shown: the job has judged its candidates and has not failed. */
export const HIGHLIGHT_MAYBE_LISTED_JOB_STATUSES: readonly HighlightJobStatus[] = [
  HighlightJobStatus.COMPLETED,
  HighlightJobStatus.COMPLETED_PARTIAL,
  HighlightJobStatus.QUEUED,
  HighlightJobStatus.RUNNING,
  HighlightJobStatus.PAUSED_CREDITS,
];

/** The only statuses a pick starts from: the job is finished and nobody works on it. */
export const HIGHLIGHT_MAYBE_PICKABLE_JOB_STATUSES: readonly HighlightJobStatus[] = [
  HighlightJobStatus.COMPLETED,
  HighlightJobStatus.COMPLETED_PARTIAL,
];

/**
 * The stages a pick puts back to work. COPY is not one of them: a picked maybe keeps its template
 * title, description and tags (the owner can edit them), so the only extra cost is its render.
 */
export const HIGHLIGHT_MAYBE_REOPENED_STAGES: readonly HighlightStage[] = [
  HighlightStage.RENDER,
  HighlightStage.FINALIZE,
];

/** `POST /highlights/jobs/:id/maybes/:candidateId/pick`: per client and minute. */
// invariant(security): an abuse brake on a route that reopens a job; plan limits and the approved cap bound the money.
export const HIGHLIGHT_MAYBE_PICK_THROTTLE = { default: { limit: 20, ttl: 60_000 } };
