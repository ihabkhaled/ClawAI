// "Maybe" clips (owner decision 8, ADR-237 amendment): when fewer clips pass the quality bar than the
// user asked for, the best of the ones below the bar are offered, and one is rendered only when the
// user picks it. Everything here is a pure rule over rows already read.

import {
  HighlightAspect,
  HighlightCategory,
  HighlightErrorCode,
  type HighlightMaybeView,
  type HighlightPlanPolicy,
  Locale,
} from '@claw/shared-types';

import { isInLanguage } from '../../../../common/utilities/language.utility';
import {
  highlightCandidateDetailsSchema,
  highlightCandidateEvidenceSchema,
} from '../../contracts/schemas/highlight-candidate.schema';
import type { HighlightResearchBrief } from '../../contracts/schemas/highlight-research-brief.schema';
import { toEnumMember } from '../../contracts/utilities/highlight-enum.utility';
import { isHighlightResultsExpired } from '../../contracts/utilities/highlight-result-retention.utility';
import { highlightTemplateCopy } from '../../copy/utilities/highlight-copy-template.utility';
import { highlightJobAspects } from '../../render/utilities/highlight-render-aspect.utility';
import { cleanHighlightText } from '../../research/utilities/highlight-untrusted-text.utility';
import {
  HIGHLIGHT_CLIP_MAX_EVIDENCE_ITEMS,
  HIGHLIGHT_CLIP_MAX_JURORS,
  HIGHLIGHT_CLIP_REASON_MAX_CHARS,
} from '../../selection/constants/highlight-ranking.constants';
import { HighlightDropReason } from '../../selection/enums/highlight-drop-reason.enum';
import { HIGHLIGHT_MAYBE_PICKABLE_JOB_STATUSES } from '../constants/highlight-maybe.constants';
import type {
  HighlightMaybeCandidateRow,
  HighlightMaybeClipData,
  HighlightMaybeDecision,
  HighlightMaybeFacts,
  HighlightMaybeJobRow,
  HighlightMaybeRange,
  HighlightMaybeVoteRow,
} from '../types/highlight-maybe.types';
import type { HighlightPlanUsage } from '../types/highlight-job-records.types';

/** The clips the user asked for that the job does not have: each is a place a maybe can take. */
export function highlightMaybeOpenPlaces(clipCount: number, liveClips: number): number {
  return Math.max(0, clipCount - liveClips);
}

/** A candidate rejected only because its score was below the bar (never a duplicate or a flagged one). */
export function isHighlightMaybeCandidate(candidate: HighlightMaybeCandidateRow): boolean {
  const details = highlightCandidateDetailsSchema.safeParse(candidate.details);
  return (
    details.success &&
    details.data.dropReason === HighlightDropReason.LOW_QUALITY &&
    candidate.finalScore !== null
  );
}

function overlaps(first: HighlightMaybeRange, second: HighlightMaybeRange): boolean {
  return first.startMs < second.endMs && second.startMs < first.endMs;
}

/**
 * The maybes to show: the best-scored ones that do not touch a moment the job already has a clip
 * for, as many as there are places left. A moment is never offered twice.
 */
export function listHighlightMaybes(
  candidates: readonly HighlightMaybeCandidateRow[],
  liveRanges: readonly HighlightMaybeRange[],
  places: number,
): HighlightMaybeCandidateRow[] {
  return candidates
    .filter(
      (candidate) =>
        isHighlightMaybeCandidate(candidate) &&
        !liveRanges.some((range) => overlaps(range, candidate)),
    )
    .sort(
      (first, second) =>
        (second.finalScore ?? 0) - (first.finalScore ?? 0) || first.startMs - second.startMs,
    )
    .slice(0, places);
}

/** The words of the judge who rated it highest, in the user's language; else what was observed. */
function maybeReason(
  candidate: HighlightMaybeCandidateRow,
  votes: readonly HighlightMaybeVoteRow[],
  language: string,
): string {
  const best = votes
    .filter((vote) => vote.comment !== null && vote.comment !== '')
    .sort((first, second) => second.score - first.score)[0];
  const observed = isInLanguage(candidate.reason, language) ? candidate.reason : '';
  return cleanHighlightText(best?.comment ?? observed, HIGHLIGHT_CLIP_REASON_MAX_CHARS);
}

export function toHighlightMaybeView(
  candidate: HighlightMaybeCandidateRow,
  votes: readonly HighlightMaybeVoteRow[],
  language: string,
): HighlightMaybeView {
  return {
    id: candidate.id,
    startMs: candidate.startMs,
    endMs: candidate.endMs,
    category: toEnumMember(HighlightCategory, candidate.category) ?? HighlightCategory.BEST_SCENE,
    score: Math.round(candidate.finalScore ?? 0),
    reason: maybeReason(candidate, votes, language),
    jurorCount: Math.min(HIGHLIGHT_CLIP_MAX_JURORS, votes.length),
  };
}

/** The seconds inside the cut the candidate stands on, one per second, in time order. */
function evidenceOf(candidate: HighlightMaybeCandidateRow): { atMs: number; note: null }[] {
  const stored = highlightCandidateEvidenceSchema.safeParse(candidate.evidence);
  const seen = new Set<number>();
  return (stored.success ? stored.data : [])
    .map((item) => item.atMs)
    .filter((atMs) => {
      const second = Math.floor(atMs / 1_000);
      const keep = atMs >= candidate.startMs && atMs <= candidate.endMs && !seen.has(second);
      if (keep) seen.add(second);
      return keep;
    })
    .slice(0, HIGHLIGHT_CLIP_MAX_EVIDENCE_ITEMS)
    .sort((first, second) => first - second)
    .map((atMs) => ({ atMs, note: null }));
}

/** The clip a pick creates: template text (the owner can edit it) and the verdict as explanation. */
export function buildHighlightMaybeClip(input: {
  candidate: HighlightMaybeCandidateRow;
  votes: readonly HighlightMaybeVoteRow[];
  rank: number;
  job: Pick<HighlightMaybeJobRow, 'outputLanguage' | 'title'>;
  brief: HighlightResearchBrief | null;
}): HighlightMaybeClipData {
  const { candidate, votes, rank, job } = input;
  const category =
    toEnumMember(HighlightCategory, candidate.category) ?? HighlightCategory.BEST_SCENE;
  const reason = maybeReason(candidate, votes, job.outputLanguage);
  const details = highlightCandidateDetailsSchema.safeParse(candidate.details);
  const verdict = details.success ? details.data : null;
  const language = toEnumMember(Locale, job.outputLanguage);
  const copy = highlightTemplateCopy({
    reason,
    sourceTitle: job.title,
    rank,
    category,
    startMs: candidate.startMs,
    endMs: candidate.endMs,
    brief: input.brief,
    language: language ?? Locale.EN,
  });
  return {
    startMs: candidate.startMs,
    endMs: candidate.endMs,
    category: candidate.category,
    ...copy,
    language: job.outputLanguage,
    explanation: {
      reason,
      evidence: evidenceOf(candidate),
      proposedBy: Math.min(
        HIGHLIGHT_CLIP_MAX_JURORS,
        Math.round((verdict?.support ?? 0) * votes.length),
      ),
      jurorCount: Math.min(HIGHLIGHT_CLIP_MAX_JURORS, votes.length),
      agreement: verdict?.agreement ?? null,
      boundary: verdict?.boundary ?? null,
      verification: verdict?.verification ?? null,
      flags: verdict?.flags ?? [],
    },
  };
}

/** What rendering one picked maybe costs: the plan's price for every shape the job makes. */
export function highlightMaybeCostMicroUsd(
  plan: Pick<HighlightPlanPolicy, 'priceMicroUsdPerRendition'>,
  job: Pick<HighlightMaybeJobRow, 'aspect'>,
): bigint {
  const aspect = toEnumMember(HighlightAspect, job.aspect) ?? HighlightAspect.BOTH;
  return BigInt(plan.priceMicroUsdPerRendition) * BigInt(highlightJobAspects(aspect).length);
}

/** The approved maximum a job needs for one more pick, or null when its own covers it. */
export function highlightMaybeRequiredApproval(
  job: Pick<HighlightMaybeJobRow, 'approvedMaxMicroUsd' | 'chargedMicroUsd'>,
  costMicroUsd: bigint,
): bigint | null {
  const required = job.chargedMicroUsd + costMicroUsd;
  return required > job.approvedMaxMicroUsd ? required : null;
}

/**
 * The approval rule of a pick, the one a resume has: the approval never goes down, a raise stays
 * under the policy's ceiling, and what the job has been charged plus this render must fit under it.
 */
export function highlightMaybeApproval(input: {
  job: Pick<HighlightMaybeJobRow, 'approvedMaxMicroUsd' | 'chargedMicroUsd'>;
  costMicroUsd: bigint;
  requested: bigint | null;
  maxApprovedMaxMicroUsd: number;
}): HighlightMaybeDecision {
  const { job, requested } = input;
  if (requested !== null && requested < job.approvedMaxMicroUsd) {
    return { allowed: false, errorCode: HighlightErrorCode.HIGHLIGHT_APPROVAL_TOO_LOW };
  }
  const raised = requested !== null && requested > job.approvedMaxMicroUsd;
  if (raised && requested > BigInt(input.maxApprovedMaxMicroUsd)) {
    return { allowed: false, errorCode: HighlightErrorCode.HIGHLIGHT_APPROVAL_TOO_HIGH };
  }
  const approved = raised ? requested : job.approvedMaxMicroUsd;
  return approved < job.chargedMicroUsd + input.costMicroUsd
    ? { allowed: false, errorCode: HighlightErrorCode.HIGHLIGHT_APPROVAL_TOO_LOW }
    : { allowed: true, approvedMaxMicroUsd: approved };
}

/** Why a job cannot start a pick now, or null: finished, results live, source video still kept. */
export function highlightMaybeStateError(
  job: Pick<
    HighlightMaybeJobRow,
    'status' | 'clipsExpireAt' | 'resultsWipedAt' | 'sourceExpiresAt'
  >,
  now: Date,
): HighlightErrorCode | null {
  if (!HIGHLIGHT_MAYBE_PICKABLE_JOB_STATUSES.includes(job.status)) {
    return HighlightErrorCode.HIGHLIGHT_INVALID_STATE;
  }
  if (isHighlightResultsExpired(job, now)) return HighlightErrorCode.HIGHLIGHT_RESULTS_EXPIRED;
  // The source is the only thing a render reads: without it the engine would have to fetch it again.
  return job.sourceExpiresAt === null || job.sourceExpiresAt.getTime() <= now.getTime()
    ? HighlightErrorCode.HIGHLIGHT_SOURCE_EXPIRED
    : null;
}

/** A pick makes the job work again, so it meets the running-jobs and storage limits of a new job. */
export function highlightMaybeLimitError(
  plan: Pick<HighlightPlanPolicy, 'concurrentJobs' | 'maxStoredBytes'>,
  usage: HighlightPlanUsage,
): HighlightErrorCode | null {
  if (usage.activeJobs >= plan.concurrentJobs)
    return HighlightErrorCode.HIGHLIGHT_CONCURRENCY_LIMIT;
  return usage.storedBytes >= BigInt(plan.maxStoredBytes)
    ? HighlightErrorCode.HIGHLIGHT_STORAGE_LIMIT
    : null;
}

/** Every refusal of a pick, in the order the user should hear it. */
export function decideHighlightMaybePick(
  facts: HighlightMaybeFacts,
  context: {
    now: Date;
    plan: Pick<HighlightPlanPolicy, 'concurrentJobs' | 'maxStoredBytes'>;
    costMicroUsd: bigint;
    requested: bigint | null;
    maxApprovedMaxMicroUsd: number;
  },
): HighlightMaybeDecision {
  const { job } = facts;
  const refused = (errorCode: HighlightErrorCode): HighlightMaybeDecision => ({
    allowed: false,
    errorCode,
  });
  if (!facts.isMaybe) return refused(HighlightErrorCode.HIGHLIGHT_NOT_FOUND);
  const state = highlightMaybeStateError(job, context.now);
  if (state !== null) return refused(state);
  if (highlightMaybeOpenPlaces(job.clipCount, facts.liveClips) === 0) {
    return refused(HighlightErrorCode.HIGHLIGHT_INVALID_STATE);
  }
  const limit = highlightMaybeLimitError(context.plan, facts.usage);
  if (limit !== null) return refused(limit);
  return highlightMaybeApproval({
    job,
    costMicroUsd: context.costMicroUsd,
    requested: context.requested,
    maxApprovedMaxMicroUsd: context.maxApprovedMaxMicroUsd,
  });
}
